import type {Burst3D} from '../contracts/native-burst3d.ts';
import type {NativeParticleMedium} from '../contracts/native-particle-medium.ts';
/** Authoring measurement only. Units are explicit; no implicit meter conversion in runtime. */
export function measureParticleScale(input:{bounds:{min:number[];max:number[]};worldMatrix:readonly number[];burst:Burst3D;medium?:NativeParticleMedium;metersPerUnit:number}){
 const {bounds,worldMatrix:m,burst:b,medium,metersPerUnit}=input;
 if(m.length!==16 || [...m,...bounds.min,...bounds.max,metersPerUnit].some(n=>!Number.isFinite(n)) || metersPerUnit<=0 || bounds.min.length!==3 || bounds.max.length!==3 || bounds.max.some((v,i)=>v<bounds.min[i])) throw new Error('PARTICLE_SCALE_INVALID');
 // Runtime billboard construction preserves the three affine column lengths.
 const baseSize=bounds.max.map((v,i)=>(v-bounds.min[i])*Math.hypot(m[i*4],m[i*4+1],m[i*4+2]));
 const scales=[b.scaleCurve.x,b.scaleCurve.y,b.scaleCurve.z];
 const diameter=Math.max(...baseSize)*Math.max(...scales);
 const velocity=[b.velocity.x,b.velocity.y,b.velocity.z];
 const velocityWorld=b.worldSpace?velocity:[0,1,2].map(i=>m[i]*velocity[0]+m[i+4]*velocity[1]+m[i+8]*velocity[2]);
 const gravity=[b.gravity.x,b.gravity.y,b.gravity.z];
 const gravityWorld=b.worldSpace||b.detachOnTrigger?gravity:[0,1,2].map(i=>m[i]*gravity[0]+m[i+4]*gravity[1]+m[i+8]*gravity[2]);
 return {units:'scene-unit',metersPerUnit,baseSize,peakDiameter:diameter,peakDiameterMeters:diameter*metersPerUnit,softDistance:medium?.softDistance??0,softToPeakDiameter:diameter>0?(medium?.softDistance??0)/diameter:null,durationSeconds:b.durationTicks/60,velocityWorldUnitsPerSecond:velocityWorld,gravityWorldUnitsPerSecondSquared:gravityWorld,reservedInstances:b.count*b.maxBursts};
}
