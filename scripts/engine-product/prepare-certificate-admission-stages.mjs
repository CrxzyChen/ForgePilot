/** Separate the original native activity query from JavaScript range admission. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-certificate-submit-stages.mjs');
const event="(globalThis as any).__n08Cadence?.event('submit-certificate-admission',certificateSubmit,";
const patches=[
 ["  const gl=this.gl;if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');",
  `  const gl=this.gl;${event}0);if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');${event}1);`],
 ["  if(!blocks)throw Error('SUMMARY_EMPTY');",`${event}2);  if(!blocks)throw Error('SUMMARY_EMPTY');`],
];
let code=readFileSync(source,'utf8').replaceAll('N08-CERTIFICATE-SUBMIT-STAGES.json','N08-CERTIFICATE-ADMISSION-STAGES.json');
const anchor="let code=readFileSync(source,'utf8')";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`patches.push(...${JSON.stringify(patches)});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-admission-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
