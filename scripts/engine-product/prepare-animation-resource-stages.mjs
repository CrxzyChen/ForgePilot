/** Time complete synchronous callers, not every individual key operation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-current-main-gpu-phases.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-CURRENT-MAIN-GPU-PHASES.json','N08-ANIMATION-RESOURCE-STAGES.json');
const stages=String.raw`
if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){
 const patches=[
 ['  const requests:SelectedAnimatedModelRequest[]=[];',"  const resourceRequestsStarted=cpuPhases?performance.now():0;\n  const requests:SelectedAnimatedModelRequest[]=[];"],
 ['  const reference=controllerDemandReferences.get(gl)',"  cpuPhases?.cost('animation_resource_requests',performance.now()-resourceRequestsStarted);\n  cpuPhases?.count('animation_resource_requests',requests.length);\n  const reference=controllerDemandReferences.get(gl)"],
 ['  const animationBytes = (selectedActive',"  const resourceBudgetStarted=cpuPhases?performance.now():0;\n  const animationBytes = (selectedActive"],
 ['    !Number.isSafeInteger(animationBytes)',"    !Number.isSafeInteger(animationBytes)"],
 ];
 for(const [before,after]of patches.slice(0,3)){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}
 const before='  if (\n    !Number.isSafeInteger(animationBytes)',after="  cpuPhases?.cost('animation_resource_budget',performance.now()-resourceBudgetStarted);\n  if (\n    !Number.isSafeInteger(animationBytes)";
 const needle=code.includes(before)?before:before.replaceAll('\n','\r\n');assert.equal(code.split(needle).length,2,needle);edits.push({path:resolve(file),before:needle,after});code=code.replace(needle,after);return code;
}
`;
replace("JSON.stringify(dispose+'  if (resolve(file) === main) {')","JSON.stringify("+JSON.stringify(stages)+"+dispose+'  if (resolve(file) === main) {')");
const importEnd=code.indexOf('const append=String.raw`');assert(importEnd>0);
code=code.slice(0,importEnd).replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href))+code.slice(importEnd);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-resource-stage-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),stages,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
