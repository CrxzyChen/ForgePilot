/** Existing bounded CPU observer alongside the unchanged stage capture. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/input-stage-refresh.mjs');
let code=readFileSync(source,'utf8');
const appendix=`
import {observeWebGlCpuPhases,webGlCpuPhases} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\','/'))};
import {SkinOutputCertificate} from ${JSON.stringify(resolve('studio/electron/renderer/skin-output-certificate.ts').replaceAll('\\','/'))};
import {WebGlSkinner} from ${JSON.stringify(resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/'))};
{const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;let cpu:any;
let active=false,overflow=0;const acquisition:any[]=[];
for(const[owner,key]of [[SkinOutputCertificate.prototype,'enqueue'],[SkinOutputCertificate.prototype,'read'],[WebGlSkinner,'submitUnpublishedInstancedBatch']]as const){
const target=owner as any,original=target[key];target[key]=function(...args:any[]){if(!active)return original.apply(this,args);const start=performance.now();try{return original.apply(this,args);}finally{if(acquisition.length<4096)acquisition.push({stage:key,start,end:performance.now()});else overflow++;}};}
const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
trace.begin=()=>{observeWebGlCpuPhases(canvas());begin();active=true;};
trace.end=()=>{active=false;end();cpu=webGlCpuPhases(canvas());};
trace.report=()=>({...report(),cpu,acquisition:{rows:acquisition,overflow}, cpuScope:'Original bounded last128completed transactions; not full120input cohort'});}
`;
const marker="const old=\"    return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};\";";
assert.equal(code.split(marker).length,2);
code=code.replace(marker,`replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+${JSON.stringify(appendix)});
  `+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-stage-cpu-adapter-')),generated=join(out,'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),appendix,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
