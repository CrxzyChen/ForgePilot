import assert from 'node:assert/strict';
import {Ajv2020} from 'ajv/dist/2020.js';
import projection from '../schemas/runtime-projection.schema.json' with {type:'json'};
import {nativeBuiltinComponents} from '../studio/compiler/native-project-contract.ts';
import {MESH_VARIANTS_DESCRIPTOR as mesh,WATER_INTERACTION_DESCRIPTOR as water} from '../studio/contracts/native-scene-interaction.ts';
import {selectedMeshVariants,selectedWaterInteraction} from '../studio/resource-validation/native-scene-interaction.ts';
import {native3dPart} from '../studio/presentation/native-render3d.ts';
import {captureWaterImpulses} from '../studio/presentation/water-impulses.ts';
const defaults=(d:any)=>Object.fromEntries(d.fields.map((f:any)=>[f.name,structuredClone(f.default)]));
const resources=new Map<any,any>(['base','altered','broken'].map((name,i)=>['neutral:'+name,{id:'neutral:'+name,kind:'mesh',projectPath:'assets/'+name+'.glb',sourceHash:String(i).repeat(64)}]));
const object:any={id:'neutral:body',name:'body',order:0,visible:true,enabled:true,components:[{id:'neutral:mesh',type:'render:mesh3d',enabled:true,data:{mesh:'neutral:base',color:'#ffffff',roughness:.5}},{id:'neutral:variants',type:mesh.type,enabled:true,data:{...defaults(mesh),alteredMesh:'neutral:altered',brokenMesh:'neutral:broken'}},{id:'neutral:water',type:water.type,enabled:true,data:{...defaults(water),startTick:10}}]};
assert.deepEqual(nativeBuiltinComponents([mesh.type,water.type],'game-project/10'),[mesh,water]);
for(const type of [mesh.type,water.type])assert.throws(()=>nativeBuiltinComponents([type],'game-project/9'));
for(const state of ['base','altered','broken']){object.components[1].data.state=state;assert.equal(selectedMeshVariants(object,resources)!.asset.id,'neutral:'+state);}
object.components[1].enabled=false;assert.equal(selectedMeshVariants(object,resources)!.asset.id,'neutral:base');object.components[1].enabled=true;
for(const [k,v]of [['version','/2'],['state','destroyed'],['alteredMesh','neutral:absent'],['brokenMesh','neutral:base'],['extra',0]]){const o=structuredClone(object);o.components[1].data[k as string]=v;assert.throws(()=>selectedMeshVariants(o,resources));}
for(const type of ['render:mesh-lod','render:burst3d','render:animation','animation:controller']){const o=structuredClone(object);o.components.push({type});assert.throws(()=>selectedMeshVariants(o,resources));}
for(const [k,v]of [['version','/2'],['startTick',1.5],['durationTicks',601],['surfaceY',Infinity],['radius',0],['maxImpulses',5],['extra',0]]){const o=structuredClone(object);o.components[2].data[k as string]=v;assert.throws(()=>selectedWaterInteraction(o));}
const affine:any=[1,0,0,0,1,0,0,0,1,2,0,0];
const part=native3dPart(object,affine,()=>`render:neutral/body-mesh`,resources,true)!;
assert.equal(part.drawables[0].asset!.id,'neutral:broken');assert.equal(part.drawables[0].meshVariants!.resources.length,3);
const a=captureWaterImpulses(part.drawables[0],undefined,10);assert.equal(a.waterImpulses!.length,1);
const schema=new Ajv2020({strict:false}).compile({$defs:projection.$defs,$ref:'#/$defs/Drawable'});
assert(schema(a),JSON.stringify(schema.errors));
const malformed=structuredClone(a);malformed.waterImpulses![0].origin=[Infinity,0];assert(!schema(malformed));
const moved=structuredClone(a);moved.worldMatrix![12]=200;const b=captureWaterImpulses(moved,a,11);assert.equal(b.waterImpulses![0].origin[0],2);
const next=structuredClone(b);next.waterInteraction!.startTick=20;const c=captureWaterImpulses(next,b,20);assert.equal(c.waterImpulses!.length,2);
const cold=captureWaterImpulses(next,undefined,30);assert.equal(cold.waterImpulses!.length,0);
const canceled=structuredClone(c);canceled.waterInteraction!.startTick=-1;assert.equal(captureWaterImpulses(canceled,c,30).waterImpulses!.length,0);
assert.equal(captureWaterImpulses(c,c,200).waterImpulses!.length,0);
console.log(JSON.stringify({status:'PASS',cases:['/10 admission and /9 rejection','three states and disabled base','five malformed variant fields','four conflicting capabilities','seven malformed water fields','ordinary typed projection','origin detachment','overlap','cold restore','cancel','expiry']}));
