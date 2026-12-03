/** Keep all GPU admission; overlap only detached static shadow planning. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SHADOW-OVERLAP.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-overlap-candidate-')),sources=[];
for(const row of spec.sources){
 assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);
 let code=readFileSync(row.path,'utf8').replaceAll('\r\n','\n');const changes=[];
 const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);changes.push([a,b]);};
 patch('task:Generator<void,T,void>,observer?:WebGlCpuPhaseObserver):Generator<PresentationYield,T,void>',
       'task:Generator<void,T,void>,observer?:WebGlCpuPhaseObserver,onSubmitted?:()=>void):Generator<PresentationYield,T,void>');
 patch("    observer?.pause();yield 'gpu-pending';observer?.resume();}}",
       "    const prepare=onSubmitted;onSubmitted=undefined;prepare?.();\n    observer?.pause();yield 'gpu-pending';observer?.resume();}}");
 const start=code.indexOf('  // The detached transaction owns this list across the draw-ready barrier.');
 const end=code.indexOf('  let preparedShadowCasters:',start);assert(start>0&&end>start);
 let shadow=code.slice(start,end);
 shadow=shadow.replace('  const prepareShadowCasters = (): ShadowCaster[] => {',
   '  const staticShadowRows = new Map<RuntimeDrawableProjection,ShadowCaster[]>();\n  const prepareShadowCasters = (staticOnly=false): ShadowCaster[] => {');
 const loop='    for (const drawable of snapshot.payload.drawables) {';assert.equal(shadow.split(loop).length,2);
 shadow=shadow.replace(loop,loop+`
      if(staticOnly&&drawable.animation)continue;
      const previous=staticShadowRows.get(drawable);
      if(previous){casters.push(...previous);continue;}
      const offset=casters.length;
      try{`);
 const close='    }\n    return casters;';assert.equal(shadow.split(close).length,2);
 shadow=shadow.replace(close,`      }finally{if(staticOnly)staticShadowRows.set(drawable,casters.slice(offset));}
    }
    return casters;`);
 patch(code.slice(start,end),'');
 const before='  if(selectedActive && input.animationBatch?.enabled!==false){\n    const allowance=';
 patch(before,shadow+before);
 patch('allowance,cpuPhases,demand,asyncIdentity),cpuPhases)',
       'allowance,cpuPhases,demand,asyncIdentity),cpuPhases,asyncIdentity?()=>{prepareShadowCasters(true);}:undefined)');
 const candidate=join(out,'webgl3d-renderer.ts');writeFileSync(candidate,code);
 sources.push({path:row.path,originalSha256:row.sha256,candidate,sha256:hashFile(candidate),changes});
}
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-shadow-overlap-candidate/1',contract,contractSha256:hashFile(contract),sources,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({manifest}));
