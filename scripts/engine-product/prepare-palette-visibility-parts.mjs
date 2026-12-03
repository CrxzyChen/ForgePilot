/** Diagnostic-only nested wall scopes; no production instrumentation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-controller-demand-parts.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-CONTROLLER-DEMAND-PARTS.json','N08-PALETTE-VISIBILITY-PARTS.json');
const additions={
 'studio/animation/native-controller-palette.ts':[
  ['prepare(poses:readonly NativeAnimationPoseSnapshot[],expectedTick:number):NativeControllerPaletteFrame{',`prepare(poses:readonly NativeAnimationPoseSnapshot[],expectedTick:number,observe?:(name:string,ms:number)=>void):NativeControllerPaletteFrame{
    const measured:Record<string,number>={setup:0,actor_admission:0,matrix_admission:0,compose_pack:0,actor_commit:0,frame_commit:0};let partStarted=observe?performance.now():0;
    const part=(name:string)=>{if(!observe)return;const now=performance.now();measured[name]+=now-partStarted;partStarted=performance.now();};`],
  ['    for(const pose of poses){','    part("setup");\n    for(const pose of poses){'],
  ['      const worlds=new Map','      part("actor_admission");\n      const worlds=new Map'],
  ['      const palettes=this.#groups.map','      part("matrix_admission");\n      const palettes=this.#groups.map'],
  ['      actors.set(pose.instance,{palettes,weights});','      part("compose_pack");\n      actors.set(pose.instance,{palettes,weights});part("actor_commit");'],
  ['frameSkinGroups.set(frame,identities);frames.add(frame);return frame;','frameSkinGroups.set(frame,identities);frames.add(frame);part("frame_commit");if(observe)for(const[name,ms]of Object.entries(measured))observe(name,ms);return frame;'],
 ],
 'studio/electron/renderer/webgl-controller-model-resource.ts':[
  ['frame=resource.palette.prepare(packet.observation.actors,tick);','frame=resource.palette.prepare(packet.observation.actors,tick,(name,ms)=>observer?.cost("palette_part_"+name,ms));observer?.count("palette_part_calls",1);'],
 ],
 'studio/electron/renderer/webgl3d-renderer.ts':[
  ['  const demandOuterStarted=performance.now();',`  const demandVisibilityTimes={resource:0,matrix:0,frustum:0};
  const demandMatrixFor=(drawable:RuntimeDrawableProjection)=>{const start=performance.now();const value=matrixFor(drawable);demandVisibilityTimes.matrix+=performance.now()-start;return value;};
  const demandVisibleFor=(...args:Parameters<typeof visibleFor>)=>{const start=performance.now();const value=visibleFor(...args);demandVisibilityTimes.frustum+=performance.now()-start;return value;};
  const demandOuterStarted=performance.now();`],
  ['    const outline=Math.max(...webGlModelResource(gl,request.resource).parts.map(part=>Math.abs(part.outline[0])));','    const resourceStarted=performance.now();\n    const outline=Math.max(...webGlModelResource(gl,request.resource).parts.map(part=>Math.abs(part.outline[0])));\n    demandVisibilityTimes.resource+=performance.now()-resourceStarted;'],
  ["const main=visibleFor(drawable.id,'demand-main',bounds,viewProjection,matrixFor(drawable),outline);","const main=demandVisibleFor(drawable.id,'demand-main',bounds,viewProjection,demandMatrixFor(drawable),outline);"],
  ["const shadow=shadowProjection?visibleFor(drawable.id,'demand-shadow',bounds,shadowProjection,matrixFor(drawable)):false;","const shadow=shadowProjection?demandVisibleFor(drawable.id,'demand-shadow',bounds,shadowProjection,demandMatrixFor(drawable)):false;"],
  ['},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;','},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;\n  for(const[name,ms]of Object.entries(demandVisibilityTimes))cpuPhases?.cost("demand_visibility_"+name,ms);'],
 ],
};
replace("const extra='",'for(const[path,extra]of Object.entries('+JSON.stringify(additions)+')){(patches[path]??=[]).push(...extra);}\nconst extra=\'');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-visibility-part-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),additions,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
