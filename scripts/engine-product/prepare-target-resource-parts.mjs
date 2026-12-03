/** Current resource subphases and exact presentation-instance cost identity. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-post-cutover-gl-state.mjs'),outerSource=resolve('scripts/engine-product/prepare-post-cutover-native-trace.mjs');
const contract=resolve('docs/development/contracts/N08-TARGET-RESOURCE-PARTS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
const patches=[
 ['  cpuPhases?.begin(snapshot.tick);',"  cpuPhases?.begin(snapshot.tick);let partAt=cpuPhases?.activeNow()??0;const resourcePart=(name:string)=>{if(cpuPhases){const now=cpuPhases.activeNow();cpuPhases.cost('resource_part_'+name,now-partAt);partAt=now;}};"],
 ['  const camera =',"  resourcePart('resource_indexes');const camera ="],
 ['  let actorInputs=selectedPresenter.controls.actors(',"  resourcePart('camera');let actorInputs=selectedPresenter.controls.actors("],
 ['  const selectedActive=actorInputs.length>0;',"  resourcePart('actor_controls');const selectedActive=actorInputs.length>0;"],
 ['  const otherResourceBytes = assertViewportResourceBudget(',"  resourcePart('projection_setup');const otherResourceBytes = assertViewportResourceBudget("],
 ['  const directionalLights =',"  resourcePart('resource_budget');const directionalLights ="],
 ['  const requests:SelectedAnimatedModelRequest[]=[];',"  resourcePart('shadow_setup');const requests:SelectedAnimatedModelRequest[]=[];"],
 ['  const reference=controllerDemandReferences.get(gl),',"  resourcePart('request_build');const reference=controllerDemandReferences.get(gl),"],
 ['  const animationBytes = (selectedActive',"  resourcePart('demand_and_cadence');const animationBytes = (selectedActive"],
 ['    const allowance=256*1024*1024-otherResourceBytes-(instancePool',"    resourcePart('animation_budget');const allowance=256*1024*1024-otherResourceBytes-(instancePool"],
 ['  // The detached transaction owns this list across the draw-ready barrier.',"  resourcePart('animation_prepare'); // The detached transaction owns this list across the draw-ready barrier."],
 ["    cpuPhases?.mark('resources_camera');","    resourcePart('closure_setup');cpuPhases?.mark('resources_camera');"],
];
const needle=' changes.push(["pendingPresentations.set(input.canvas,pending);}"';
const escaped=JSON.stringify(patches).replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${');
replace(needle,' changes.push(...'+escaped+');\n'+needle);
const observer=`if(resolve(file)===resolve('studio/electron/renderer/webgl-cpu-phase-observer.ts')){
 code=code.replace('private samples: { tick: number;', 'private samples: { instanceId:number; tick: number;');
 const before='this.samples.push({ tick: this.pending.tick,',after='this.samples.push({ instanceId:(globalThis as any).__n08FenceTrace.report().instances.active,tick: this.pending.tick,';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
`;
// The scalar trace reports the current executing presentation instance.
replace('let hook=`','let hook=`'+observer);
const hook=`import {observeWebGlCpuPhases,webGlCpuPhases} from "D:/game-creator/studio/electron/renderer/webgl3d-renderer.ts";
{const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
Object.assign(globalThis,{__n08CpuStart:()=>observeWebGlCpuPhases(canvas()),__n08CpuReport:()=>webGlCpuPhases(canvas())});}`;
const marker='// Add transformations to the underlying ordinary builder before it is emitted.';
replace(marker,'append += '+JSON.stringify(hook)+';\n'+marker);
const absolute=(text,origin)=>text.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(origin),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/target-resource-build-adapter-')),inner=join(out,'inner.mjs'),outer=join(out,'prepare.mjs');
writeFileSync(inner,absolute(code,source));
let top=readFileSync(outerSource,'utf8');const from="const source=resolve('scripts/engine-product/prepare-post-cutover-gl-state.mjs');";assert.equal(top.split(from).length,2);top=top.replace(from,`const source=${JSON.stringify(inner)};`);writeFileSync(outer,absolute(top,outerSource));
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),outerSource,outerSha256:hashFile(outerSource),contract,contractSha256:hashFile(contract),patches,edits,inner,innerSha256:hashFile(inner),outer,outerHash:hashFile(outer)},null,2));
await import(pathToFileURL(outer).href);
