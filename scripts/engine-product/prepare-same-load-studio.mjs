/** Ordinary Studio with read-on-demand delivery counters, no candidate scheduling. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract = resolve('docs/development/contracts/N08-SAME-LOAD-COMPARISON.json');
let code = readFileSync(source, 'utf8');
const append = `\nimport {webGlSelectedAnimationWork,webGlVisibilityLastFrameWork,webGlPrimitiveInstanceWork} from './webgl3d-renderer.ts';
Object.assign(window,{__n08SameLoadCoverage:()=>{const c=document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl');if(!c)throw Error('NO_GAME_CANVAS');const gl=c.getContext('webgl2')!,ext=gl.getExtension('WEBGL_debug_renderer_info');return {animation:webGlSelectedAnimationWork(c),visibility:webGlVisibilityLastFrameWork(c),primitive:webGlPrimitiveInstanceWork(c),gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};}});\n`;
const anchor = 'code = code.replace(/';
assert.equal(code.split(anchor).length,2);
const insert = `replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});\n`+
  `replace('const edits = [];',${JSON.stringify('const edits = [];'+[import.meta.filename,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});\n`;
code = code.replace(anchor,()=>insert+anchor);
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/same-load-studio-build-'));
const generated = join(out,'prepare.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,append,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
