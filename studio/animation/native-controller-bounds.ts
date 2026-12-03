import type {NativeControllerMorphGpuInput} from '../contracts/native-controller-morph-gpu.ts';
import {isOwnedNativeControllerMorphGpuInput} from './native-controller-morph-gpu.ts';
import type {RenderBounds} from '../engine-math/conservative-frustum.ts';
type Box={min:number[];max:number[]};
type JointBatch={values:Float64Array;valid:Uint8Array};
function invalid():never{throw Error('NATIVE_CONTROLLER_CONSERVATIVE_BOUNDS_INVALID');}
/** One immutable cold part. Joint slots are private packing, never SDK IDs. */
export class NativeControllerBounds{
 // Sixteen fixed joint slots; unused entries remain empty.
 // eslint-disable-next-line unicorn/no-new-array
 readonly #boxes:(Box|undefined)[]=new Array(16);
 constructor(vertices:Uint8Array,morph:NativeControllerMorphGpuInput){
  const corners=vertices.byteLength/128;
  if((corners!==384&&corners!==1536)||!isOwnedNativeControllerMorphGpuInput(morph)||morph.deltas.length!==corners*24)invalid();
  const bytes=new DataView(vertices.buffer,vertices.byteOffset,vertices.byteLength),matrix=morph.partTransform?.map(Math.fround);
  if(matrix&&(matrix.length!==16||matrix.some(v=>!Number.isFinite(v))||matrix[3]!==0||matrix[7]!==0||matrix[11]!==0||matrix[15]!==1))invalid();
  for(let corner=0;corner<corners;corner++){
   const position=[0,1,2].map(axis=>bytes.getFloat32(corner*128+axis*4,true));
   if(position.some(v=>!Number.isFinite(v))||bytes.getFloat32(corner*128+12,true)!==1)invalid();
   const radius=[0,0,0];
   for(let target=0;target<2;target++)for(let axis=0;axis<3;axis++){
    const offset=corner*24+target*12;
    radius[axis]+=matrix?[0,1,2].reduce((n,column)=>n+Math.abs(matrix[column*4+axis]!*morph.deltas[offset+column]!),0):Math.abs(morph.deltas[offset+axis]!);
   }
   if(radius.some(v=>!Number.isFinite(v)))invalid();
   let sum=0;
   for(const offset of [64,96])for(let slot=0;slot<4;slot++){
    const joint=bytes.getUint32(corner*128+offset+slot*4,true),weight=bytes.getFloat32(corner*128+offset+16+slot*4,true);
    if(joint>=16||!Number.isFinite(weight)||weight<0)invalid();sum+=weight;if(weight===0)continue;
    const low=position.map((p,axis)=>p-radius[axis]!),high=position.map((p,axis)=>p+radius[axis]!);
    const box=this.#boxes[joint];if(box)for(let axis=0;axis<3;axis++){box.min[axis]=Math.min(box.min[axis]!,low[axis]!);box.max[axis]=Math.max(box.max[axis]!,high[axis]!);}
    else this.#boxes[joint]={min:low,max:high};
   }
   if(Math.abs(sum-1)>1e-5)invalid();
  }
  for(const box of this.#boxes)if(box){Object.freeze(box.min);Object.freeze(box.max);Object.freeze(box);}Object.freeze(this.#boxes);Object.freeze(this);
 }
 /** Transform at most16*8 box corners; never touch384 source/GPU vertices. */
 transformed(packed:Uint8Array):{bounds:RenderBounds;jointCornerTransforms:number}{return this.#transformed(packed);}
 /** Frame-scoped fixed storage: sixteen matrices and conservative contributions. */
 jointBatch(){
  const rows:JointBatch={values:new Float64Array(16*25),valid:new Uint8Array(16)};
  return(packed:Uint8Array)=>{try{return this.#transformed(packed,rows);}catch(error){rows.valid.fill(0);throw error;}};
 }
 #transformed(packed:Uint8Array,rows?:JointBatch):{bounds:RenderBounds;jointCornerTransforms:number}{
  if(packed.byteLength!==16*64)invalid();
  const data=new DataView(packed.buffer,packed.byteOffset,packed.byteLength),matrices=new Float64Array(256);
  for(let joint=0;joint<16;joint++){
   const at=joint*16;for(let i=0;i<16;i++){const value=data.getFloat32(joint*64+i*4,true);if(!Number.isFinite(value))invalid();matrices[at+i]=value;}
   if(matrices[at+3]!==0||matrices[at+7]!==0||matrices[at+11]!==0||matrices[at+15]!==1)invalid();
  }
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],magnitude=[0,0,0];let count=0,represented=0;
  for(let joint=0;joint<16;joint++){const box=this.#boxes[joint];if(!box)continue;const at=joint*16;
   represented+=8;
   if(rows){
    const base=joint*25,v=rows.values;let same=rows.valid[joint]===1;
    if(same)for(let lane=0;lane<16;lane++)if(!Object.is(matrices[at+lane],v[base+lane])){same=false;break;}
    if(!same){
     for(let axis=0;axis<3;axis++){v[base+16+axis]=Infinity;v[base+19+axis]=-Infinity;v[base+22+axis]=0;}
     for(let ix=0;ix<2;ix++)for(let iy=0;iy<2;iy++)for(let iz=0;iz<2;iz++){
      const x=ix===0?box.min[0]!:box.max[0]!,y=iy===0?box.min[1]!:box.max[1]!,z=iz===0?box.min[2]!:box.max[2]!;
      for(let axis=0;axis<3;axis++){
       const t0=matrices[at+axis]!*x,t1=matrices[at+4+axis]!*y,t2=matrices[at+8+axis]!*z,t3=matrices[at+12+axis]!,point=0+t0+t1+t2+t3;
       v[base+22+axis]=Math.max(v[base+22+axis]!,0+Math.abs(t0)+Math.abs(t1)+Math.abs(t2)+Math.abs(t3));v[base+16+axis]=Math.min(v[base+16+axis]!,point);v[base+19+axis]=Math.max(v[base+19+axis]!,point);
      }
     }
     for(let lane=0;lane<16;lane++)v[base+lane]=matrices[at+lane]!;
     rows.valid[joint]=1;count+=8;
    }
    for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis]!,v[base+16+axis]!);max[axis]=Math.max(max[axis]!,v[base+19+axis]!);magnitude[axis]=Math.max(magnitude[axis]!,v[base+22+axis]!);}
    continue;
   }
   for(let ix=0;ix<2;ix++)for(let iy=0;iy<2;iy++)for(let iz=0;iz<2;iz++){
    const x=ix===0?box.min[0]!:box.max[0]!,y=iy===0?box.min[1]!:box.max[1]!,z=iz===0?box.min[2]!:box.max[2]!;
    for(let axis=0;axis<3;axis++){
     const t0=matrices[at+axis]!*x,t1=matrices[at+4+axis]!*y,t2=matrices[at+8+axis]!*z,t3=matrices[at+12+axis]!,point=0+t0+t1+t2+t3;
     magnitude[axis]=Math.max(magnitude[axis]!,0+Math.abs(t0)+Math.abs(t1)+Math.abs(t2)+Math.abs(t3));min[axis]=Math.min(min[axis]!,point);max[axis]=Math.max(max[axis]!,point);
    }count++;
   }
  }
  for(let axis=0;axis<3;axis++){
   const allowance=Math.max(magnitude[axis]!,Math.abs(min[axis]!),Math.abs(max[axis]!),1)*1e-4;
   min[axis]-=allowance;max[axis]+=allowance;
  }
  if(!represented||[...min,...max].some(v=>!Number.isFinite(Math.fround(v))))invalid();
  return{bounds:{min:min as [number,number,number],max:max as [number,number,number]},jointCornerTransforms:count};
 }
}
