/** Partition remaining resource preparation without changing production sources. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-animation-resource-stages.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-ANIMATION-RESOURCE-STAGES.json','N08-RESOURCE-PREPARATION-PARTS.json');
const header='function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{';
const start=`  cpuPhases?.begin(snapshot.tick);
  cpuPhases?.cost('render_preflight',performance.now()-resourcePreflightStarted);
  let resourcePartStarted=cpuPhases?.activeNow()??0;
  const resourcePart=(name:string)=>{if(cpuPhases){const now=cpuPhases.activeNow();cpuPhases.cost('resource_part_'+name,now-resourcePartStarted);resourcePartStarted=now;}};`;
const patches=[
 [header,header+'\n  const resourcePreflightStarted=performance.now();'],
 ['  cpuPhases?.begin(snapshot.tick);',start],
 ['  const camera =','  resourcePart("frame_setup");\n  const camera ='],
 ['  const otherResourceBytes = assertViewportResourceBudget(','  resourcePart("camera_controls");\n  const otherResourceBytes = assertViewportResourceBudget('],
 ['  const directionalLights =','  resourcePart("viewport_budget");\n  const directionalLights ='],
 ['  const resourceRequestsStarted=','  resourcePart("light_projection");\n  const resourceRequestsStarted='],
 ['  const reference=controllerDemandReferences.get(gl)','  resourcePart("animation_requests");\n  const reference=controllerDemandReferences.get(gl)'],
 ['  const resourceBudgetStarted=','  resourcePart("controller_demand");\n  const resourceBudgetStarted='],
 ["  cpuPhases?.cost('animation_resource_budget',performance.now()-resourceBudgetStarted);","  cpuPhases?.cost('animation_resource_budget',performance.now()-resourceBudgetStarted);\n  resourcePart('animation_budget');"],
 ['  let preparedShadowCasters: ShadowCaster[] | undefined;','  resourcePart("animation_prepare");\n  let preparedShadowCasters: ShadowCaster[] | undefined;'],
];
const extra='\nconst partPatches='+JSON.stringify(patches)+';\nfor(const [before,after]of partPatches){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}\n';
replace('code=code.replace(needle,after);return code;','code=code.replace(needle,after);'+extra+'return code;');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/resource-preparation-part-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
