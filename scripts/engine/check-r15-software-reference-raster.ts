import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {identity,multiply,inverse,trs,transform,normal,perspective,shadowProjection,raster,triangle,pbr,shadowVisibility,decode,encode} from './software-reference-raster.ts';
import {runEngineGate} from './evidence.ts';
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-10,JSON.stringify({a,b}));
const vertex=(x:number,y:number,z:number,w=1,a:number[]=[x,y])=>({clip:[x*w,y*w,z*w,w] as [number,number,number,number],attributes:a});
await runEngineGate('R15','r15-render-animation/1','software-reference-raster','INDEPENDENT_CPU_MATH_RASTER_PRIMITIVES_FULL_PARENT_IMAGES_NOT_RUN',[
 {id:'independent-affine-camera-matrix-depth-and-normal-hand-computable-identities',run(){
  const m=trs([2,3,4],[0,0,0,1],[2,3,4]),inv=inverse(m);multiply(m,inv).forEach((v,i)=>near(v,identity()[i]!));
  assert.deepEqual(transform(m,[1,1,1,1]),[4,6,8,1]);const n=normal(m,[1,0,0]);assert.deepEqual(n,[1,0,0]);
  const proj=perspective(Math.PI/2,1,1,10),close=transform(proj,[0,0,-1,1]),far=transform(proj,[0,0,-10,1]);near(close[2]/close[3],0);near(far[2]/far[3],1);
  const s=shadowProjection([0,0,0],3,[0,-1,0],1024);near(transform(s.matrix,[0,0,0,1])[2],.5);near(s.depthSpan,6*1024/1022);
  for(const value of[0,.0031308,.01,.1,.5,1])near(decode(encode(value)),value);
  return {depthRange:'0..1',matrix:'INDEPENDENT_GAUSS_JORDAN',shaderImport:false};
 }},
 {id:'pixel-center-coverage-depth-occlusion-six-plane-clipping-winding-and-four-samples',run(){
  const target=raster(4,4),covered:number[]=[];
  triangle(target,[vertex(-1,-1,.4),vertex(1,-1,.4),vertex(-1,1,.4)],false,s=>{covered.push(s.y*4+s.x);});
  assert.equal(covered.length,10);assert(covered.includes(12));assert(!covered.includes(3));
  let behind=0;triangle(target,[vertex(-1,-1,.8),vertex(1,-1,.8),vertex(-1,1,.8)],false,()=>{behind++;});assert.equal(behind,0);
  let closer=0;triangle(target,[vertex(-1,-1,.2),vertex(1,-1,.2),vertex(-1,1,.2)],false,()=>{closer++;});assert.equal(closer,10);
  let culled=0;triangle(target,[vertex(-1,1,.1),vertex(1,-1,.1),vertex(-1,-1,.1)],false,()=>{culled++;});assert.equal(culled,0);
  const clipped=raster(4,4);triangle(clipped,[vertex(-2,-1,.5),vertex(1,-1,.5),vertex(0,2,.5)],true,()=>{});assert(clipped.work.clippedTriangles>1);
  const behindNear=raster(4,4);triangle(behindNear,[vertex(-1,-1,-.1),vertex(1,-1,-.1),vertex(-1,1,-.1)],true,()=>{throw Error('Near clip failed');});assert.equal(behindNear.work.depthPassedSamples,0);
  const ms=raster(4,4,true);triangle(ms,[vertex(-1,-1,.5),vertex(1,-1,.5),vertex(-1,1,.5)],false,()=>{});assert.equal(ms.work.depthPassedSamples,32);
  return {coveredCenters:covered.length,depthRejects:10,multisampleCovered:32,clipPlanes:6};
 }},
 {id:'perspective-interpolation-and-analytic-derivatives-independent-of-render-shaders',run(){
  const target=raster(2,2),rows:any[]=[];
  triangle(target,[vertex(-1,-1,.5,1,[0]),vertex(1,-1,.5,2,[1]),vertex(-1,1,.5,1,[0])],false,s=>{rows.push(s);});
  const sample=rows.find(s=>s.x===0&&s.y===1);assert(sample);near(sample.attributes[0],1/7);near(sample.dx[0],16/49);near(sample.dy[0],0);
  return {sampleValue:sample.attributes[0],dx:sample.dx[0],dy:sample.dy[0]};
 }},
 {id:'hand-computable-pbr-and-pcf-depth-mask-invalid-input-and-independent-import-guard',run(){
  const response=pbr([1,1,1],0,1,[0,0,1],[0,0,1],[0,0,1]);response.forEach(v=>near(v,.97/Math.PI));
  assert.deepEqual(pbr([1,1,1],0,1,[0,0,1],[0,0,1],[0,0,-1]),[0,0,0]);
  const depth=new Float64Array(16);depth.fill(.6);near(shadowVisibility(depth,4,identity(),0,[0,0,.5],[1,0,0],[0,1,0]),1);
  depth.fill(.4);near(shadowVisibility(depth,4,identity(),0,[0,0,.5],[1,0,0],[0,1,0]),0);
  depth.fill(.4);depth[5]=.6;near(shadowVisibility(depth,4,identity(),0,[-.25,.25,.5],[1,0,0],[0,1,0]),1/9);
  assert.throws(()=>inverse(new Array(16).fill(0)));assert.throws(()=>perspective(0,1,1,10));assert.throws(()=>trs([0,0,0],[0,0,0,0],[1,1,1]));assert.throws(()=>raster(4096,1));
  assert.throws(()=>triangle(raster(1,1),[vertex(NaN,0,.5),vertex(1,0,.5),vertex(0,1,.5)],true,()=>{}));assert.throws(()=>pbr([1,1,1],2,1,[0,0,1],[0,0,1],[0,0,1]));
  assert(!/\b(?:import|require)\b/.test(readFileSync('scripts/engine/software-reference-raster.ts','utf8').replace(/\/\*[^]*?\*\//g,'').replace(/\/\/[^\n]*/g,'')));
  return {ggxWhiteNormalResponse:response[0],pcfSamples:9,invalidCases:6,productionDependencies:0,fullParent:'NOT_RUN'};
 }}
],['scripts/engine/software-reference-raster.ts','scripts/engine/check-r15-software-reference-raster.ts','docs/design/R15-INDEPENDENT-SOFTWARE-WHOLE-IMAGE-CONTRACT.json','artifacts/engine-functional/R15/software-whole-image-before/run-Mmd28w/result.json']);
