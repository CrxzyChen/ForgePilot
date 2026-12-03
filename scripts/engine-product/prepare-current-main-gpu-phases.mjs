/** Current ordinary build with opt-in main-pass GPU and CPU phase diagnostics. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CURRENT-MAIN-GPU-PHASES.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
let code=readFileSync(source,'utf8');
const append=String.raw`
import {observeWebGlGpuPass,webGlGpuPassTimes,observeWebGlCpuPhases,webGlCpuPhases} from './webgl3d-renderer.ts';
{let started:any,stopped=false;
const canvas=()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl');if(!(c instanceof HTMLCanvasElement))throw Error('N08_GPU_PHASE_CANVAS');return c;};
Object.assign(globalThis,{
 __n08MainGpuPhaseStart:()=>{if(started)throw Error('N08_GPU_PHASE_DUPLICATE_START');const c=canvas();observeWebGlGpuPass(c);if(!observeWebGlCpuPhases(c))throw Error('N08_CPU_PHASE_CONTEXT');started={at:performance.now(),tick:(window as any).__n08Tick,frames:(window as any).__n08Draws.report().frames.length};return started;},
 __n08MainGpuPhaseStop:()=>{if(!started||stopped)throw Error('N08_GPU_PHASE_STOP');stopped=true;const c=canvas(),gpu=webGlGpuPassTimes(c),cpu=webGlCpuPhases(c);observeWebGlGpuPass(c,false);return{start:started,stop:{at:performance.now(),tick:(window as any).__n08Tick,frames:(window as any).__n08Draws.report().frames.length},gpu,cpu,retirement:(globalThis as any).__n08MainGpuRetirement};}
});}
`;
const dispose=String.raw`
if(resolve(file)===resolve('studio/electron/renderer/webgl-gpu-pass-observer.ts')){
 const before='this.samples = []; this.disposed = true; }',after='this.samples = []; this.disposed = true; (globalThis as any).__n08MainGpuRetirement={created:this.created,deleted:this.deleted,pending:this.pending.length,active:Boolean(this.active||this.ended),disposed:this.disposed}; }';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
`;
const anchor="const generated = join(out, 'prepare.mjs');";
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
replace('  if (resolve(file) === main) {',${JSON.stringify(dispose+'  if (resolve(file) === main) {')});
replace('const edits = [];',${JSON.stringify('const edits = [];bindings['+JSON.stringify(contract)+']=hashFile('+JSON.stringify(contract)+');')});
`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-main-gpu-phase-build-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,append,dispose,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
