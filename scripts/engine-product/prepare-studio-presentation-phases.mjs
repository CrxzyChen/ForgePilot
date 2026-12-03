/** Expose existing bounded phase observation in an isolated ordinary build. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-PRESENTATION-PHASES.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/presentation-phases-adapter-'));
let code=readFileSync(source,'utf8');
const append=`\nimport {observeWebGlCpuPhases,webGlCpuPhases,webGlSelectedAnimationWork} from './webgl3d-renderer.ts';
const n08PhaseCanvas=()=>document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl')!;
Object.assign(window,{__n08BeginPresentationPhases:()=>observeWebGlCpuPhases(n08PhaseCanvas()),__n08PresentationPhases:()=>({rows:webGlCpuPhases(n08PhaseCanvas()),work:webGlSelectedAnimationWork(n08PhaseCanvas())})});\n`;
const before='this.samples.push({ tick: this.pending.tick, elapsedMs: this.pending.last - this.pending.start,',after='this.samples.push({ waitMs:this.idleMs, tick: this.pending.tick, elapsedMs: this.pending.last - this.pending.start,';
const transform=`  if(resolve(file)===resolve('studio/electron/renderer/webgl-cpu-phase-observer.ts')){const before=${JSON.stringify(before)},after=${JSON.stringify(after)};assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);}\n  if (resolve(file) === main) {`;
const bindings=[source,contract,import.meta.filename].map(p=>p.replaceAll('\\','/'));
const extra=`
replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
replace('  if (resolve(file) === main) {',${JSON.stringify(transform)});
replace('bindings[origin]=hashFile(origin);',${JSON.stringify(bindings.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')+"profile.presentationPhases='bounded-existing-128rows-with-yield-wall-time';bindings[origin]=hashFile(origin);")});
`;
const marker='code = code.replace(/(^import';assert.equal(code.split(marker).length,2);code=code.replace(marker,extra+'\n'+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),append,before,after},null,2));
await import(pathToFileURL(generated).href);
