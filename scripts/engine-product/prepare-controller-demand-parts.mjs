/** Partition unchanged demand work in an isolated build of current production. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CONTROLLER-DEMAND-PARTS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-demand-build-adapter-'));
const paths={gl:resolve('scripts/engine-product/prepare-post-cutover-gl-state.mjs'),outer:resolve('scripts/engine-product/prepare-post-cutover-native-trace.mjs'),resource:resolve('scripts/engine-product/prepare-target-resource-parts.mjs')};
const generated={gl:join(out,'gl.mjs'),outer:join(out,'outer.mjs'),resource:join(out,'prepare.mjs')};
const replace=(code,a,b)=>{assert.equal(code.split(a).length,2,a);return code.replace(a,b);};
const absolute=(code,origin)=>code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(origin),f)).href));
const gl=readFileSync(paths.gl,'utf8').replaceAll('N08-POST-CUTOVER-NATIVE-TRACE.json','N08-CONTROLLER-DEMAND-PARTS.json');
writeFileSync(generated.gl,absolute(gl,paths.gl));
let outer=readFileSync(paths.outer,'utf8').replaceAll('N08-POST-CUTOVER-NATIVE-TRACE.json','N08-CONTROLLER-DEMAND-PARTS.json');
outer=replace(outer,"const source=resolve('scripts/engine-product/prepare-post-cutover-gl-state.mjs');",`const source=${JSON.stringify(generated.gl)};`);
writeFileSync(generated.outer,absolute(outer,paths.outer));
let resource=readFileSync(paths.resource,'utf8').replaceAll('N08-TARGET-RESOURCE-PARTS.json','N08-CONTROLLER-DEMAND-PARTS.json');
resource=replace(resource,"const source=resolve('scripts/engine-product/prepare-post-cutover-gl-state.mjs'),outerSource=resolve('scripts/engine-product/prepare-post-cutover-native-trace.mjs');",`const source=${JSON.stringify(generated.gl)},outerSource=${JSON.stringify(generated.outer)};`);
// The resource adapter redirects the source declaration in our derived outer.
resource=replace(resource,'const from="const source=resolve(\'scripts/engine-product/prepare-post-cutover-gl-state.mjs\');";',`const from=${JSON.stringify('const source='+JSON.stringify(generated.gl)+';')};`);
resource=replace(resource,'const patches=[',`const patches=[['},forceFull,numericOwner?.controllerBounds):undefined;','},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;'],`);
const patches=[
 ['frameBounds?:ControllerFrameBoundsCache):ControllerDemand{','frameBounds?:ControllerFrameBoundsCache,observer?:WebGlCpuPhaseObserver):ControllerDemand{ let at=observer?.activeNow()??0;const part=(name:string)=>{if(observer){const now=observer.activeNow();observer.cost("demand_part_"+name,now-at);at=now;}};'],
 [' const seen=new Set<string>()',' part("packet_ownership");const seen=new Set<string>()'],
 [' let frames=demandFrames.get(raw);',' part("request_validation");let frames=demandFrames.get(raw);'],
 [' const bounds=new Map<string,RenderBounds>()',' part("palette");const bounds=new Map<string,RenderBounds>()'],
 [' for(const request of requests){const mask=test(',' part("bounds");for(const request of requests){const mask=test('],
 [' const result={frame,bounds,needed,work:',' part("visibility");const result={frame,bounds,needed,work:'],
 [' demandOwners.set(result,{packet,resource});return result;',' demandOwners.set(result,{packet,resource});part("finalize");return result;'],
];
const escaped=JSON.stringify(patches).replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${');
const hook=`if(resolve(file)===resolve('studio/electron/renderer/webgl-controller-model-resource.ts')){for(const[before,after]of ${escaped}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`;
resource=replace(resource,"replace('let hook=`','let hook=`'+observer);","replace('let hook=`','let hook=`'+"+JSON.stringify(hook)+"+observer);");
writeFileSync(generated.resource,absolute(resource,paths.resource));
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),patches,hook,sources:Object.fromEntries(Object.values(paths).map(p=>[p,hashFile(p)])),generated:Object.fromEntries(Object.values(generated).map(p=>[p,hashFile(p)]))},null,2));
await import(pathToFileURL(generated.resource).href);
