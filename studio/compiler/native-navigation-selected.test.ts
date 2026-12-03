import test from 'node:test';
import assert from 'node:assert/strict';
import {compileNativeNavigation,nativeNavigationSelection} from './native-navigation.ts';
import type {NativeCompiledPhysics} from '../contracts/compiled-project.ts';
function source(){return {version:'native-navigation/3',dimension:'2d',id:'nav:xy',map2d:{version:'native-navigation-map2d/1',polygons:[{id:'region:room',layer:1,outer:[[-8,-8],[8,-8],[8,8],[-8,8]],holes:[[[-1,-2],[1,-2],[1,2],[-1,2]]]}]},config:{radius:.3,height:1.8,cell_size:.15,cell_height:.1,climb:.2,slope_degrees:45},avoidance:{version:1,neighbors:16,distance:4,horizon:1},agents:[{id:'agent:a',body:'body:a',anchor_offset:[0,0],speed:2,arrival_distance:.15,layers:1}]};}
const physics={version:'native-physics/3',world:{dimension:'2d',bodies:[{id:'body:a',motion:'kinematic',sensor:false,shape:{kind:'ball',radius:.25},collider:{offset:[0,0]}}]}} as NativeCompiledPhysics['physics'];
const compile=(s:unknown)=>compileNativeNavigation(s,physics,[],'game-project/9','native-scene-navigation/2');
await test('selected navigation compiler admits XY holes and explicitly matching version/dimension',()=>{
  assert.deepEqual(compile(source()),source());
  assert.throws(()=>compileNativeNavigation(source(),physics,[],'game-project/9'));
  assert.throws(()=>nativeNavigationSelection({version:'native-scene-navigation/1',source:'nav.json'},'game-project/9',{version:'native-scene-physics/1',dimension:'2d',gravity:[0,0],capacity:1,layers:[]}));
  assert.equal(nativeNavigationSelection({version:'native-scene-navigation/2',source:'nav.json'},'game-project/9',{version:'native-scene-physics/1',dimension:'2d',gravity:[0,0],capacity:1,layers:[]})?.version,'native-scene-navigation/2');
});
await test('selected navigation compiler rejects geometry, layer, velocity and topology overreach',()=>{
  const mutations:((s:ReturnType<typeof source>)=>void)[]=[s=>{s.map2d.polygons[0]!.outer.reverse();s.map2d.polygons[0]!.outer[1]=[-8,-8];},s=>{s.map2d.polygons[0]!.holes[0]![0]=[-8,0];},s=>{s.map2d.polygons[0]!.layer=16;},s=>{s.agents[0]!.anchor_offset.push(0);},s=>{s.agents[0]!.layers=32768;},s=>{s.avoidance.neighbors=17;},s=>{s.avoidance.distance=.1;},s=>{s.dimension='3d';},s=>{s.agents.push({...s.agents[0]!});}];
  for(const mutate of mutations){const s=source();mutate(s);assert.throws(()=>compile(s));}
  assert.throws(()=>compile({...source(),map2d:{...source().map2d,portals:[]}}));
  const p=structuredClone(physics);p.world.bodies[0]!.motion='dynamic';assert.throws(()=>compileNativeNavigation(source(),p,[],'game-project/9','native-scene-navigation/2'));
});
await test('selected 3D source retains geometry/region admission and rejects 2D-only fields',()=>{
  const s=source();const p=structuredClone(physics);p.world.dimension='3d';p.world.bodies[0]!.shape={kind:'capsule',radius:.25,half_height:.5};p.world.bodies[0]!.collider.offset=[0,0,0];
  const {map2d:_,...base}=s;const three={...base,dimension:'3d',geometry:{vertices:[[-4,0,-4],[-4,0,4],[4,0,-4],[4,0,4]],triangles:[[0,1,2],[2,1,3]]},agents:s.agents.map(a=>({...a,anchor_offset:[0,0,0]}))};
  assert.deepEqual(compileNativeNavigation(three,p,[],'game-project/9','native-scene-navigation/2'),three);
  assert.throws(()=>compileNativeNavigation({...three,map2d:s.map2d},p,[],'game-project/9','native-scene-navigation/2'));
});
