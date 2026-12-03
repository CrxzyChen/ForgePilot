import assert from 'node:assert/strict';
import {NativeControllerBounds} from '../../studio/animation/native-controller-bounds.ts';
import {compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart} from '../../studio/animation/native-controller-morph-gpu.ts';
import {runEngineGate} from './evidence.ts';
const morph=compileNativeControllerMorphGpuInput({version:'native-controller-morph/1',baseSourceHash:'a'.repeat(64),cornerIds:Array.from({length:1536},(_,i)=>'vertex:c'+i),
 partTransform:[-2,0,0,0,1.5,3,0,0,0,0,.5,0,0,0,0,1],
 targets:[{id:'morph:a',name:'A',defaultWeight:0,deltas:[{vertexId:'vertex:c0',position:[1,2,-3]}]},{id:'morph:b',name:'B',defaultWeight:0,deltas:[{vertexId:'vertex:c0',position:[-4,1,2]}]}]},'b'.repeat(64),'a'.repeat(64));
const part=nativeControllerMorphGpuPart(morph,0,384);
function vertices(){const bytes=new Uint8Array(384*128),v=new DataView(bytes.buffer);for(let corner=0;corner<384;corner++){
 for(const[axis,value]of [1,2,3,1].entries())v.setFloat32(corner*128+axis*4,value,true);
 v.setUint32(corner*128+64,0,true);v.setUint32(corner*128+96,1,true);v.setFloat32(corner*128+80,.25,true);v.setFloat32(corner*128+112,.750009,true);
 }return bytes;}
function palette(){const bytes=new Float32Array(256);for(let joint=0;joint<16;joint++)bytes.set([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],joint*16);
 bytes.set([-2,0,0,0,1.5,3,0,0,0,0,.5,0,4,-2,3,1],0);bytes.set([.3,.2,0,0,0,2,0,0,0,0,-4,0,-3,5,2,1],16);return bytes;}
await runEngineGate('R15','r15-render-animation/1','controller-conservative-bounds','NEUTRAL_COLD_BOXES_REFLECTION_MORPH_FULL_DOMAIN_AND_LATE_INVALIDS_PARTIAL_ACTUAL_GPU_SEPARATE',[
 {id:'two-morph-signs-nonuniform-reflected-and-sheared-joint-skin-weight-sum-tolerance-contained',run(){const cold=new NativeControllerBounds(vertices(),part),p=palette(),r=cold.transformed(new Uint8Array(p.buffer));assert.equal(r.jointCornerTransforms,16);let positions=0;
  for(const a of [-1,-.5,0,.5,1])for(const b of [-1,-.5,0,.5,1]){
   const delta=[a-4*b,2*a+b,-3*a+2*b],position=[1-2*delta[0]!+1.5*delta[1]!,2+3*delta[1]!,3+.5*delta[2]!];
   for(let axis=0;axis<3;axis++){
    const joint=(offset:number)=>Math.fround(Math.fround(Math.fround(p[offset+axis]!*position[0]!)+Math.fround(p[offset+4+axis]!*position[1]!))+Math.fround(p[offset+8+axis]!*position[2]!)+p[offset+12+axis]!);
    const expected=Math.fround(Math.fround(joint(0)*Math.fround(.25))+Math.fround(joint(16)*Math.fround(.750009)));
    assert(expected>=r.bounds.min[axis]!&&expected<=r.bounds.max[axis]!);positions++;
   }
  }assert.equal(positions,75);return{positions,jointCornerTransforms:r.jointCornerTransforms,scope:'Independent neutral f32 arithmetic and full morph sign grid; actual GPU containment is a separate ten-epoch gate.'};
 }},
 {id:'late384th-invalid-position-affine-w-weight-and-zero-weight-joint-slot-reject-cold-admission',run(){let rejected=0;for(const[offset,value,kind]of [[0,NaN,'f'],[12,2,'f'],[80,-1,'f'],[80,2,'f'],[108,16,'u']] as const){const v=vertices(),view=new DataView(v.buffer);if(kind==='u')view.setUint32(383*128+offset,value,true);else view.setFloat32(383*128+offset,value,true);assert.throws(()=>new NativeControllerBounds(v,part),/CONSERVATIVE_BOUNDS_INVALID/);rejected++;}
  assert.throws(()=>new NativeControllerBounds(vertices().subarray(128),part),/CONSERVATIVE_BOUNDS_INVALID/);assert.throws(()=>new NativeControllerBounds(vertices(),nativeControllerMorphGpuPart(morph,0,383)),/CONSERVATIVE_BOUNDS_INVALID/);return{rejected:rejected+2};
 }},
 {id:'late16th-unused-joint-nonfinite-affine-invalid-size-and-f32-overflow-reject-entire-bound',run(){const cold=new NativeControllerBounds(vertices(),part);let rejected=0;for(const[index,value]of [[255,NaN],[243,1],[0,3.4028234663852886e38]] as const){const p=palette();p[index]=value;assert.throws(()=>cold.transformed(new Uint8Array(p.buffer)),/CONSERVATIVE_BOUNDS_INVALID/);rejected++;}
  assert.throws(()=>cold.transformed(new Uint8Array(15*64)),/CONSERVATIVE_BOUNDS_INVALID/);return{rejected:rejected+1};
 }}
],['scripts/engine/check-r15-controller-bounds.ts','studio/animation/native-controller-bounds.ts','studio/animation/native-controller-morph-gpu.ts','studio/contracts/native-controller-morph-gpu.ts','studio/engine-math/animation-math.ts','docs/design/R15-CONTROLLER-STUDIO-CULL-CONTRACT.json']);
