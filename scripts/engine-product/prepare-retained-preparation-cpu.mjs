/** Enable existing bounded CPU phase observer on current production. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-current-presentation-queue.mjs');
const contract=resolve('docs/development/contracts/N08-RETAINED-PREPARATION-CPU.json');
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after,count=1)=>{assert.equal(code.split(before).length,count+1,before);code=code.replaceAll(before,after);edits.push({before,after,count});};
replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-RETAINED-PREPARATION-CPU.json');
replace('snapshot:pending.input.snapshot,regions:step.value','snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value',2);
const hook=`
import {observeWebGlCpuPhases,webGlCpuPhases} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\','/'))};
{const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
Object.assign(globalThis,{__n08CpuStart:()=>observeWebGlCpuPhases(canvas()),__n08CpuReport:()=>webGlCpuPhases(canvas())});}
`;
replace('const append=`','const append=`'+hook);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retained-preparation-cpu-build-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
