import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/input-output-cost-build-adapter-')), records = [];
function derive(name, source, edit) {
  let code = readFileSync(source, 'utf8'); const edits = [];
  const replace = (before, after) => { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); };
  edit(replace);
  code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, pre, _q, path) => pre + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
  const generated = join(out, name + '.mjs'); writeFileSync(generated, code);
  records.push({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), edits });
  return generated;
}
const patches = [
  ['    const plans=new Map<object,InputPlan>(),', '    const n08Cost=(globalThis as any).__n08OutputCost?.start(requests.length,deferred);const plans=new Map<object,InputPlan>(),'],
  ['    if(!pending.length){this.reusedOutputs+=ordered.length;return ordered.map(row=>this.lease(row as Row));}', "    n08Cost?.mark('admission');if(!pending.length){this.reusedOutputs+=ordered.length;const leases=ordered.map(row=>this.lease(row as Row));n08Cost?.mark('commit');n08Cost?.finish(0,0);return leases;}"],
  ['      if(deferred){this.pendingPayload=', "      n08Cost?.mark('submission');if(deferred){this.pendingPayload="],
  ['          const output=this.readbackArray(c.bytes);', '          const output=this.readbackArray(c.bytes);n08Cost?.resume();'],
  ['              yield;\n            }', '              n08Cost?.mark("gather");yield;n08Cost?.resume();\n            }'],
  ['          assertGl();\n          for(const s of c.segments)validateSkinOutputSegment', '          assertGl();n08Cost?.mark("readback");\n          for(const s of c.segments)validateSkinOutputSegment'],
  ['!!s.row.plan.morph,s.row.min,s.row.max);', '!!s.row.plan.morph,s.row.min,s.row.max);n08Cost?.mark("numeric");'],
  ['      // All GPU reads and per-output numeric checks completed before publishing.', '      n08Cost?.resume();\n      // All GPU reads and per-output numeric checks completed before publishing.'],
  ['      completed=true;return leases;', '      completed=true;n08Cost?.mark("commit");n08Cost?.finish(pending.length,chunks.reduce((sum,c)=>sum+c.bytes,0));return leases;'],
];
const hook = `
if(resolve(file)===resolve('studio/electron/renderer/selected-skin-output-pool.ts')){
 const changes=${JSON.stringify(patches)};
 for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
`;
const append = `
{let enabled=false;const rows:any[]=[];
Object.assign(globalThis,{__n08OutputCost:{begin:()=>{if(enabled||rows.length)throw Error('N08_OUTPUT_COST_ALREADY_STARTED');enabled=true;},
start:(requests:number,deferred:boolean)=>{if(!enabled)return;let at=performance.now();const costs:Record<string,number>={};return{
mark:(name:string)=>{const now=performance.now();costs[name]=(costs[name]??0)+now-at;at=now;},resume:()=>{at=performance.now();},
finish:(fresh:number,bytes:number)=>{rows.push({requests,deferred,fresh,bytes,costs});if(rows.length>128)rows.shift();}};},
report:()=>rows.map(row=>({...row,costs:{...row.costs}})),end:()=>{enabled=false;}}});}
`;
const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'), replace => {
  replace('const hook=`', 'const hook=`' + hook.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${'));
  const before = '  ["  const owner=input.presentationOwner;",';
  const patch = ["if(previous.fence.poll(previous.fence.identity).status==='pending')return false;", "if(previous.fence.poll(previous.fence.identity).status==='pending'){(globalThis as any).__n08FenceTrace?.event(15,previous.input.snapshot.tick,input.snapshot.tick,0);return false;}"];
  replace(before, '  ' + JSON.stringify(patch) + ',\n' + before);
  const cpu = `
import {observeWebGlCpuPhases,webGlCpuPhases} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\','/'))};
{const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
Object.assign(globalThis,{__n08CpuStart:()=>{(globalThis as any).__n08OutputCost.begin();return observeWebGlCpuPhases(canvas());},__n08CpuReport:()=>webGlCpuPhases(canvas())});}
`;
  replace('const append=`', 'const append=`' + append + cpu);
});
const presentation = derive('presentation', resolve('scripts/engine-product/prepare-presentation-load-control.mjs'), replace => {
  replace("const earlySource=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');", 'const earlySource=' + JSON.stringify(early) + ';');
});
const overlap = derive('overlap', resolve('scripts/engine-product/prepare-production-publication-overlap.mjs'), replace => {
  replace("resolve('scripts/engine-product/prepare-presentation-load-control.mjs')", JSON.stringify(presentation));
});
const contract = resolve('docs/development/contracts/N08-INPUT-OUTPUT-COST.json');
writeFileSync(join(out, 'method.json'), JSON.stringify({ contract, contractSha256: hashFile(contract), observer: import.meta.filename, observerSha256: hashFile(import.meta.filename), patches, records }, null, 2));
await import(pathToFileURL(overlap).href);
