import assert from 'node:assert/strict';
import {nativeBuiltinComponents} from '../studio/compiler/native-project-contract.ts';
import {selectedParticleMedium} from '../studio/resource-validation/native-particle-medium.ts';
import {NATIVE_PARTICLE_MEDIUM_DESCRIPTOR as medium} from '../studio/contracts/native-particle-medium.ts';
import {NATIVE_BURST3D_DESCRIPTOR as burst} from '../studio/contracts/native-burst3d.ts';
import {native3dPart} from '../studio/presentation/native-render3d.ts';
import {captureBurstEmissions} from '../studio/presentation/native-burst-emissions.ts';
import {measureParticleScale} from '../studio/presentation/particle-scale.ts';
const defaults=(d:any)=>Object.fromEntries(d.fields.map((f:any)=>[f.name,structuredClone(f.default)]));
const b:any={...defaults(burst),surface:'alpha',facing:'billboard',detachOnTrigger:true,maxBursts:2,startTick:1};
const m=defaults(medium),object:any={id:'neutral:particle',name:'particle',order:0,visible:true,enabled:true,components:[{id:'neutral:mesh',type:'render:mesh3d',enabled:true,data:{color:'#ffffff',roughness:.5}},{id:'neutral:burst',type:'render:burst3d',enabled:true,data:b},{id:'neutral:medium',type:medium.type,enabled:true,data:m}]};
assert.deepEqual(nativeBuiltinComponents([medium.type],'game-project/10'),[medium]);assert.throws(()=>nativeBuiltinComponents([medium.type],'game-project/9'));
assert.equal(selectedParticleMedium(object)?.softDistance,.2);
for(const [field,value] of [['version','/2'],['softDistance',-1],['density',0],['scattering',1],['lighting','flat'],['unknown',true]]){const o=structuredClone(object);o.components[2].data[field as string]=value;assert.throws(()=>selectedParticleMedium(o));}
for(const change of [(o:any)=>o.components.push(structuredClone(o.components[2])),(o:any)=>o.components.shift(),(o:any)=>o.components[1].data.surface='additive',(o:any)=>o.components[1].data.lighting='scene']){const o=structuredClone(object);change(o);assert.throws(()=>selectedParticleMedium(o));}
const affine:[number,number,number,number,number,number,number,number,number,number,number,number]=[1,0,0,0,1,0,0,0,1,0,0,0];
const part=native3dPart(object,affine,(o,c)=>`render:${o}/${c}`,new Map(),true)!;assert.deepEqual(part.drawables[0].particleMedium,m);
const first=captureBurstEmissions(part.drawables[0],undefined,1);assert.equal(first.burstEmissions!.length,1);
const changed=structuredClone(first);changed.particleMedium!.density=2;assert.equal(captureBurstEmissions(changed,first,2).burstEmissions!.length,0);
const disabled=structuredClone(object);disabled.components[2].enabled=false;assert.equal(selectedParticleMedium(disabled),undefined);
const scale=measureParticleScale({bounds:{min:[-1,-1,0],max:[1,1,0]},worldMatrix:[2,0,0,0,0,2,0,0,0,0,2,0,0,0,0,1],burst:b as any,medium:m as any,metersPerUnit:.5});
assert.equal(scale.baseSize[0],4);assert.equal(scale.softDistance,.2);assert.equal(scale.durationSeconds,b.durationTicks/60);
assert.throws(()=>measureParticleScale({bounds:{min:[0,0,0],max:[1,1,1]},worldMatrix:[],burst:b as any,metersPerUnit:0}));
console.log(JSON.stringify({status:'PASS',cases:['/10 admission and /9 rejection','six malformed fields','four ownership conflicts','ordinary projection','detached appearance invalidation','disabled','world scale and invalid scale'] }));
