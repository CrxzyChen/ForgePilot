import assert from 'node:assert/strict';
import test from 'node:test';
import {startupMeshBounds} from './mobile-startup-bounds.ts';

void test('startup bounds include transformed children on the selected glTF scene',()=>{
  const glb={scene:0,scenes:[{nodes:[0]},{nodes:[2]}],nodes:[
    {translation:[15,0,30],children:[1]}, {mesh:0,scale:[-2,1,3]}, {mesh:0,translation:[800,0,800]},
  ], meshes:[{primitives:[{attributes:{POSITION:0}}]}],accessors:[{min:[1,2,3],max:[4,5,6]}]};
  const chunk=Buffer.from(JSON.stringify(glb)),header=Buffer.alloc(20);
  header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(20+chunk.length,8);
  header.writeUInt32LE(chunk.length,12);header.writeUInt32LE(0x4e4f534a,16);
  assert.deepEqual(startupMeshBounds(Buffer.concat([header,chunk])),[[7,2,39],[13,5,48]]);
});

function fixture(materials:unknown[]) {
  const json=Buffer.from(JSON.stringify({
    scenes:[{nodes:[0]}], nodes:[{mesh:0,translation:[0,5,0]}],
    meshes:[{primitives:materials.map((_,material)=>({material,attributes:{POSITION:0}}))}],
    accessors:[{min:[0,0,0],max:[1,1,1]}],materials,
  }));
  const header=Buffer.alloc(20);
  header.write('glTF');header.writeUInt32LE(json.length,12);header.writeUInt32LE(0x4e4f534a,16);
  return Buffer.concat([header,json]);
}

void test('mobile model admission preserves the widest LOD and unbounded mixed materials',()=>{
  const band=(far:number,surface:string,enter:[number,number]|null)=>({
    extras:{forgepilotDistanceBand:{version:1,surface,enter,exit:[far-1,far]}},
  });
  const limits={far:0,projected:false,shadow:false};
  const projected=band(60,'triangulated-grid/1',null);
  assert.deepEqual(startupMeshBounds(fixture([projected,band(90,'model',[3,5])]),limits),[[0,5,0],[1,6,1]]);
  assert.deepEqual(limits,{far:90,projected:true,shadow:false});
  const covered={far:0,projected:false,shadow:false};
  startupMeshBounds(fixture([band(60,'triangulated-grid/2',null)]),covered);
  assert.deepEqual(covered,{far:60,projected:true,shadow:false});
  const first={far:0,projected:false,shadow:false};
  startupMeshBounds(fixture([band(25,'model',null)]),first);
  assert.deepEqual(first,{far:25,projected:false,shadow:true});
  const mixed={far:0,projected:false,shadow:false};
  startupMeshBounds(fixture([projected,{}]),mixed);
  assert.deepEqual(mixed,{far:Infinity,projected:true,shadow:true});
});
