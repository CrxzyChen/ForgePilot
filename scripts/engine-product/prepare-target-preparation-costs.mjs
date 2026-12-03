/** Add the existing bounded CPU-phase observer, without sampled profiling. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-post-cutover-native-trace.mjs');
let code=readFileSync(source,'utf8');
const hook=`import {observeWebGlCpuPhases,webGlCpuPhases} from "D:/game-creator/studio/electron/renderer/webgl3d-renderer.ts";
{const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
Object.assign(globalThis,{__n08CpuStart:()=>observeWebGlCpuPhases(canvas()),__n08CpuReport:()=>webGlCpuPhases(canvas())});}`;
const inner='// Add transformations to the underlying ordinary builder before it is emitted.',insert=code.indexOf('\nconst anchor=');
assert(insert>0);
code=code.slice(0,insert)+`\nassert.equal(code.split(${JSON.stringify(inner)}).length,2);code=code.replace(${JSON.stringify(inner)},${JSON.stringify('append += '+JSON.stringify(hook)+';\n'+inner)});`+code.slice(insert);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/target-preparation-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated),hook},null,2));
await import(pathToFileURL(generated).href);
