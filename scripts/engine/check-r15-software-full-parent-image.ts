import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {modelPng} from '../fixtures/model-png.ts';
import {referenceScene,referenceGlb,referenceObj} from './software-reference-scene.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
const baselinePath='artifacts/engine-functional/R15/software-whole-image-before/run-Mmd28w/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(baseline.status,'PASS');for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h);
const d=baseline.cases[0].details,snapshots=JSON.parse(readFileSync(d.snapshots,'utf8')) as RuntimeRenderSnapshot[];
mkdirSync('artifacts/engine-functional/r15-software-full-parent',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-software-full-parent/run-')),files:string[]=[];
function png(path:string,width:number,height:number,rgba:Uint8Array){writeFileSync(path,modelPng(width,255,height,[0,0,0],(x,y)=>{
 const i=(y*width+x)*4;return [rgba[i]!,rgba[i+1]!,rgba[i+2]!];
}));files.push(path);}
await runEngineGate('R15','r15-render-animation/1','software-full-parent-image','INDEPENDENT_FULL_PARENT_CPU_REFERENCE_IMAGES_ONLY_BACKEND_AND_SHADOW_COMPARISON_NOT_RUN',[
 {id:'ten-full-parent672-candidates49152-skinned-corners-joint15-followers-four-lights-independent-color-depth-and-shadow-images',run(){
  const rows=[];
  for(const snapshot of snapshots){const began=performance.now(),r=referenceScene(d.root,snapshot);
   assert.deepEqual([r.counters.drawableCandidates,r.counters.staticDrawables,r.counters.animatedDrawables,r.counters.followers,r.counters.animatedCorners],[672,512,128,32,49152]);
   assert.equal(r.shadowResolution,1024);assert(r.main.depthPassedSamples>10000&&r.shadow.depthPassedSamples>10000);
   const color=join(out,'tick-'+snapshot.tick+'.png'),mask=join(out,'shadow-'+snapshot.tick+'.png');png(color,r.width,r.height,r.rgba);
   const bytes=new Uint8Array(r.width*r.height*4);let shadowPixels=0;for(let i=0;i<r.shadowMask.length;i++){bytes.set([r.shadowMask[i]!,r.shadowMask[i]!,r.shadowMask[i]!,255],i*4);if(r.shadowMask[i]!>0)shadowPixels++;}assert(shadowPixels>0);png(mask,r.width,r.height,bytes);
   rows.push({tick:snapshot.tick,elapsedMs:performance.now()-began,counters:r.counters,main:r.main,shadow:r.shadow,shadowPixels,color,mask});
   const progress=join(out,'progress.json');writeFileSync(progress,JSON.stringify(rows));if(!files.includes(progress))files.push(progress);
  }
  return {rows,scale:'EXACT_PARENT672_CANDIDATES',rendererAlgorithmDependencies:0,studioComparison:'NOT_RUN',playerComparison:'NOT_RUN',shadowIou:'NOT_RUN'};
 }},
 {id:'independent-asset-parser-malformed-header-out-of-range-index-nonfinite-and-no-production-numeric-imports',run(){
  assert.throws(()=>referenceGlb(new Uint8Array(20)));assert.throws(()=>referenceObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 4'));
  assert.throws(()=>referenceObj('v NaN 0 0'));assert.throws(()=>referenceObj('v 0 0 0\nf 1 1 1'));
  const source=readFileSync('scripts/engine/software-reference-scene.ts','utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map(m=>m[1]),['node:fs','node:crypto','node:path','../../studio/contracts/runtime-session-protocol.ts','./software-reference-raster.ts']);
  return {invalidCases:4,productionRenderMathDependencies:0,assets:'AUTHORITATIVE_HASH_PINNED',poseAlgorithm:'RUNTIME_INPUT_NOT_INDEPENDENT_POSE_QUALIFICATION'};
 }}
],['scripts/engine/software-reference-raster.ts','scripts/engine/software-reference-scene.ts','scripts/engine/check-r15-software-full-parent-image.ts','scripts/fixtures/model-png.ts','docs/design/R15-INDEPENDENT-SOFTWARE-WHOLE-IMAGE-CONTRACT.json',baselinePath,...Object.keys(baseline.artifactHashes)],()=>files);
