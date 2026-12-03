/** Boundaries around existing certificate calls; no added GL work or production changes. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-animation-submit-stages.mjs');
const e='(globalThis as any).__n08Cadence';
const mark=i=>`${e}?.event('submit-certificate',certificateSubmit,${i});`;
const patches=[
 [' enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){',
  ` enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){const certificateSubmit=${e}?.next()??0;${mark(0)}`],
 ["  if(!blocks)throw Error('SUMMARY_EMPTY');\n  this.state(()=>{",
  `  if(!blocks)throw Error('SUMMARY_EMPTY');\n  ${mark(1)}this.state(()=>{${mark(2)}`],
 ['   for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.PACK_ROW_LENGTH',mark(3)+'   for(const p of [gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.PACK_ROW_LENGTH'],
 ['   gl.activeTexture(gl.TEXTURE1);gl.bindSampler(1,null);',mark(4)+'   gl.activeTexture(gl.TEXTURE1);gl.bindSampler(1,null);'],
 ['   gl.useProgram(this.program);gl.uniform1i',mark(5)+'   gl.useProgram(this.program);gl.uniform1i'],
 ['   gl.clearBufferuiv(gl.COLOR,0,this.invalid);',mark(6)+'   gl.clearBufferuiv(gl.COLOR,0,this.invalid);'],
 ['   const invalid=this.scratch.subarray(0,blocks*8);',mark(7)+'   const invalid=this.scratch.subarray(0,blocks*8);'],
 ['   gl.readPixels(0,0,2,blocks,gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);this.check();',
  `${mark(8)}gl.readPixels(0,0,2,blocks,gl.RGBA_INTEGER,gl.UNSIGNED_INT,0);${mark(9)}this.check();${mark(10)}`],
 ['  this.targets=targets;this.blocks=blocks;',`${mark(11)}this.targets=targets;this.blocks=blocks;${mark(12)}`],
];
let code=readFileSync(source,'utf8').replaceAll('N08-ANIMATION-SUBMIT-STAGES.json','N08-CERTIFICATE-SUBMIT-STAGES.json');
const anchor='for(const[file,rows]of Object.entries(patches))';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`patches['skin-output-certificate.ts']=${JSON.stringify(patches)};\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-submit-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
