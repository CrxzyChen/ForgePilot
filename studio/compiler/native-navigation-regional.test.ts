import test from 'node:test';
import assert from 'node:assert/strict';
import {compileNativeNavigation,nativeNavigationSelection} from './native-navigation.ts';
import type {NativeCompiledPhysics} from '../contracts/compiled-project.ts';
const physics={version:'native-physics/3',world:{dimension:'3d',bodies:[{id:'body:a',motion:'kinematic',sensor:false,shape:{kind:'capsule',radius:.25,half_height:.5},collider:{offset:[0,0,0]}}]}} as NativeCompiledPhysics['physics'];
function source(n=96){return {version:'native-navigation/4',id:'nav:graph',config:{radius:.3,height:1.8,cell_size:.15,cell_height:.1,climb:.2,slope_degrees:45},agents:[{id:'agent:a',body:'body:a',anchor_offset:[0,-.66,0],speed:100,arrival_distance:.15}],regions:{version:'native-navigation-regions/2',max_resident:1,regions:Array.from({length:n},(_,i)=>({id:`region:${String(i).padStart(3,'0')}`,geometry:{vertices:[[i*10-2,0,-3],[i*10-2,0,3],[i*10+10,0,-3],[i*10+10,0,3]],triangles:[[0,1,2],[2,1,3]]}})),portals:Array.from({length:n-1},(_,i)=>({id:`portal:${String(i).padStart(3,'0')}`,regions:[`region:${String(i).padStart(3,'0')}`,`region:${String(i+1).padStart(3,'0')}`],position:[i*10+9,.1,0]}))}};}
const compile=(s:unknown)=>compileNativeNavigation(s,physics,[],'game-project/9','native-scene-navigation/3');
await test('regional graph compiler selects explicit versions, canonical source and bounded larger graph',()=>{
 const s=source(256);assert.deepEqual(compile(s),s);const shuffled=structuredClone(s);shuffled.regions.regions.reverse();shuffled.regions.portals.reverse();assert.deepEqual(compile(shuffled),s);
 assert.throws(()=>compile(source(257)));assert.throws(()=>compileNativeNavigation(s,physics,[],'game-project/9'));assert.throws(()=>compileNativeNavigation(s,physics,[],'game-project/9','native-scene-navigation/2'));assert.throws(()=>compileNativeNavigation(s,physics,[],'game-project/6','native-scene-navigation/3'));
 assert.throws(()=>nativeNavigationSelection({version:'native-scene-navigation/3',source:'nav.json'},'game-project/9',{version:'native-scene-physics/1',dimension:'2d',gravity:[0,0],capacity:1,layers:[]}));
});
await test('regional graph compiler rejects ambiguous ownership, invalid connectivity and old source mixing',()=>{
 const mutations:((s:ReturnType<typeof source>)=>void)[]=[s=>{s.regions.version='native-navigation-regions/1';},s=>{s.regions.max_resident=9;},s=>{s.agents=[];},s=>{s.regions.regions[1]!.id=s.regions.regions[0]!.id;},s=>{s.regions.portals[0]!.regions[1]='region:unknown';},s=>{s.regions.portals[0]!.regions[1]=s.regions.portals[0]!.regions[0]!;},s=>{s.regions.portals[0]!.position=[900,0,0];},s=>{s.regions.regions[0]!.geometry.triangles[0]![0]=99;},s=>{s.regions.portals=Array.from({length:1025},()=>s.regions.portals[0]!);},s=>{s.agents[0]!.speed=101;}];
 for(const mutate of mutations){const s=source();mutate(s);assert.throws(()=>compile(s));}
 for(const extra of [{geometry:source().regions.regions[0]!.geometry},{avoidance:{version:1,neighbors:16,distance:4,horizon:1}},{dimension:'3d'},{obstacle_writers:['system:a']},{backend:1}])assert.throws(()=>compile({...source(),...extra}));
 const p=structuredClone(physics);p.world.bodies[0]!.motion='dynamic';assert.throws(()=>compileNativeNavigation(source(),p,[],'game-project/9','native-scene-navigation/3'));
});
