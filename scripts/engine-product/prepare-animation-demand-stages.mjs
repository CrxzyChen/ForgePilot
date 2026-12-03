/** Refine the measured request/demand interval without changing runtime work. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-animation-submit-stages.mjs');
const e='(globalThis as any).__n08Cadence';
const mark=i=>`${e}?.event('submit-demand',submitDemand,${i});`;
const patches=[
 [' const packet=packetFor(raw,session,tick),resource=',` const submitDemand=${e}?.next()??0;${mark(0)}const packet=packetFor(raw,session,tick),resource=`],
 [' let frames=demandFrames.get(raw);',mark(1)+' let frames=demandFrames.get(raw);'],
 [' const bounds=new Map<string,RenderBounds>()',mark(2)+' const bounds=new Map<string,RenderBounds>()'],
 [' for(const request of requests){const mask=test(',mark(3)+' for(const request of requests){const mask=test('],
 [' const result={frame,bounds,needed,work:',mark(4)+' const result={frame,bounds,needed,work:'],
];
let code=readFileSync(source,'utf8').replaceAll('N08-ANIMATION-SUBMIT-STAGES.json','N08-ANIMATION-DEMAND-STAGES.json');
const anchor='for(const[file,rows]of Object.entries(patches))';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`patches['webgl-controller-model-resource.ts'].push(...${JSON.stringify(patches)});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-demand-stage-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
