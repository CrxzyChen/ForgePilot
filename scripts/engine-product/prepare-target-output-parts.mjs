/** Current exact-instance output acquisition accounting, excluding yielded idle. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-controller-demand-parts.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CONTROLLER-DEMAND-PARTS.json','N08-TARGET-OUTPUT-PARTS.json');
const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,b);};
const patches=[
 ['    const gpuLimit=Math.min(256*1024*1024,gpuAllowance);','    const observer=(globalThis as any).__n08OutputObserver as import("./webgl-cpu-phase-observer.ts").WebGlCpuPhaseObserver|undefined;let at=observer?.activeNow()??0;const outputPart=(name:string)=>{if(observer){const now=observer.activeNow();observer.cost("output_part_"+name,now-at);at=now;}};observer?.count("output_probe",1);observer?.count("output_requests",requests.length);observer?.count("output_new",0);observer?.count("output_certified",0);observer?.count("output_bytes",0);const gpuLimit=Math.min(256*1024*1024,gpuAllowance);'],
 ['    if(!pending.length){if(this.payloadBytes>gpuLimit)', '    outputPart("admission");observer?.count("output_new",pending.length);observer?.count("output_bytes",newRowBytes);if(!pending.length){if(this.payloadBytes>gpuLimit)'],
 ['this.reusedOutputs+=ordered.length;return ordered.map(row=>this.lease(row as Row));}', 'this.reusedOutputs+=ordered.length;const leases=ordered.map(row=>this.lease(row as Row));outputPart("commit");return leases;}'],
 ['      if(deferred){this.pendingPayload=', '      outputPart("submission");if(deferred){this.pendingPayload='],
 ['      let certified=false;', '      outputPart("fence_callback");let certified=false;'],
 ['      if(!certified){', '      outputPart("certificate_read");observer?.count("output_certified",Number(certified));if(!certified){'],
 ['          assertGl();\n          for(const s of c.segments)validateSkinOutputSegment', '          outputPart("readback");assertGl();outputPart("gl_error");\n          for(const s of c.segments)validateSkinOutputSegment'],
 ['!!s.row.plan.morph,s.row.min,s.row.max);','!!s.row.plan.morph,s.row.min,s.row.max);outputPart("numeric");'],
 ['      // All GPU reads and per-output numeric checks completed before publishing.', '      outputPart("readback_cleanup");\n      // All GPU reads and per-output numeric checks completed before publishing.'],
 ['      completed=true;return leases;', '      completed=true;outputPart("commit");return leases;'],
];
// These strings are interpreted inside the derived GL hook template once more.
const escaped=JSON.stringify(patches).replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${');
const hook=`if(resolve(file)===resolve('studio/electron/renderer/selected-skin-output-pool.ts')){for(const[before,after]of ${escaped}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`;
replace('const hook=`', 'const hook='+JSON.stringify(hook)+'+`');
const anchor='// The resource adapter redirects the source declaration in our derived outer.';
const rendererPatch=[['  cpuPhases?.begin(snapshot.tick);','  cpuPhases?.begin(snapshot.tick);(globalThis as any).__n08OutputObserver=cpuPhases;']];
// Resource observer also patches begin; apply this hook after its original patch.
replace(anchor,'resource=replace(resource,"const needle=",'+JSON.stringify('patches.push(...'+JSON.stringify(rendererPatch)+');\nconst needle=')+');\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/target-output-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated),patches,rendererPatch},null,2));
await import(pathToFileURL(generated).href);
