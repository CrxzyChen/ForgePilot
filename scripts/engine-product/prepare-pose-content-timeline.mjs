import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-content-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const append=`
import {isPrivateRuntimeRenderData as n08Private} from ${JSON.stringify(resolve('studio/workspace/native-runtime-publication.ts').replaceAll('\\','/'))};
import {isOwnedNativeControllerRender as n08Owned} from ${JSON.stringify(resolve('studio/resource-validation/native-controller-render.ts').replaceAll('\\','/'))};
{const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;let active=false,ended=false,overflow=0;const rows:any[]=[];
(globalThis as any).__n08ContentTrace=(a:any,b:any,unchanged:boolean)=>{if(!active)return;if(rows.length>=4096){overflow++;return;}const x=a.payload,y=b.payload;rows.push({at:performance.now(),contentTick:a.tick,tick:b.tick,sequence:b.sequence,unchanged,payload:x===y,drawables:x.drawables===y.drawables,cameras:x.cameras===y.cameras,lights:x.lights===y.lights,resources:x.resources===y.resources,scene:x.activeSceneId===y.activeSceneId,controller:x.controller===y.controller,catalog:x.controller?.catalog===y.controller?.catalog,privateBefore:n08Private(x),privateNext:n08Private(y),ownedBefore:n08Owned(x.controller),ownedNext:n08Owned(y.controller),envelope:a.protocolVersion===b.protocolVersion&&a.kind===b.kind&&a.sessionId===b.sessionId&&a.generation===b.generation&&a.correlationId===b.correlationId});};
trace.begin=()=>{active=true;begin();};trace.end=()=>{if(ended)return;ended=true;active=false;end();};trace.report=()=>({...report(),poseContent:{version:'n08-pose-content-trace/1',capacity:4096,overflow,rows:rows.map(r=>({...r}))}});}
`;
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 replace("after='      frame = next;(globalThis as any).__n08FenceTrace?.event(10,0,next.tick,0);'", "after='      (globalThis as any).__n08ContentTrace?.(content,next,unchanged);frame = next;(globalThis as any).__n08FenceTrace?.event(10,0,next.tick,0);'");
 replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+append);
});
const ordinary=derive('ordinary',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
 replace("const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "const early = derive('early', "+JSON.stringify(early)+",");
});
const contract=resolve('docs/development/contracts/N08-POSE-CONTENT-VERSION.json');
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),wrapper:import.meta.filename,wrapperSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(ordinary).href);
