import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compileGamePause} from './native-game-pause.ts';
import {validNativeGamePause} from '../contracts/native-game-pause.ts';
import type {NativeOpenCommand} from '../contracts/compiled-project.ts';
const key=(object:string,component:string)=>({object,component});
const game=key('actor:hero','instance:clock'),menu=key('menu:panel','instance:clock'),voice=key('menu:panel','instance:audio');
const source=()=>({version:'native-game-pause/2',owner:'system:menu',systems:{'system:menu':'control','system:play':'gameplay'},actions:{'input:pause':'control'},events:{},outputs:{animations:{'animation-instance:hero':'gameplay','animation-instance:menu':'control'},audio:{'voice:menu':'control'}}});
const program=()=>({systems:[{id:'system:menu',module:'module:game',export:'menu',writable:[menu,voice]},{id:'system:play',module:'module:game',export:'play',writable:[game]}],input_actions:{'input:pause':'number'},components:[[game,{component_type:'animation:clock'}],[menu,{component_type:'animation:clock'}],[voice,{component_type:'audio:voice'}]],animation:{bindings:[{id:'animation-instance:hero',key:game},{id:'animation-instance:menu',key:menu}],controllers:{bindings:[{instance:'animation-instance:hero'}]}},audio:{voices:[{id:'voice:menu',key:voice}]}} as unknown as Parameters<typeof compileGamePause>[1]);
await test('N15-02 explicit composition domains and legacy advanced-field rejection',()=>{
 const s=source();assert(validNativeGamePause(s));assert.deepEqual(compileGamePause(s,program(),{}),s);
 const old={...s,version:'native-game-pause/1'} as Record<string,unknown>;delete old.outputs;
 assert.throws(()=>compileGamePause(old,program(),{}),{code:'SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED'});
 const empty=program();empty.animation={...empty.animation,controllers:{bindings:[]}} as unknown as NativeOpenCommand['animation'];
 assert.throws(()=>compileGamePause(old,empty,{}),{code:'SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED'});
 const noActors=source();noActors.outputs.animations['animation-instance:hero']='control';assert.throws(()=>compileGamePause(noActors,empty,{}),{code:'SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED'});
 for(const field of ['activity','physics_residency','persistence_regions','network'])assert.throws(()=>compileGamePause(s,program(),{[field]:{}}),{code:'SDK_GAME_PAUSE_COMBINATION_UNSUPPORTED'});
});
await test('N15-02 rejects incomplete output sets, null selection and cross-domain writes',()=>{
 for(const change of [(s:ReturnType<typeof source>)=>Reflect.deleteProperty(s,'outputs'),(s:ReturnType<typeof source>)=>Reflect.set(s,'outputs',null),(s:ReturnType<typeof source>)=>Reflect.deleteProperty(s.outputs.animations,'animation-instance:hero'),(s:ReturnType<typeof source>)=>Reflect.set(s.outputs.audio,'voice:extra','control'),(s:ReturnType<typeof source>)=>Reflect.set(s.outputs,'extra',{})]){
  const s=source();change(s);assert.throws(()=>compileGamePause(s,program(),{}),{code:'SDK_GAME_PAUSE_SOURCE'});
 }
 for(const [system,k]of [[0,game],[1,voice]] as const){const p=program();p.systems[system].writable.push(k);assert.throws(()=>compileGamePause(source(),p,{}),{code:'SDK_GAME_PAUSE_PERMISSION'});}
 const p=program();p.components[1][1].component_type='physics:rigidbody3d';assert.throws(()=>compileGamePause(source(),p,{}),{code:'SDK_GAME_PAUSE_PERMISSION'});
 const structural=program();structural.systems[1].object_namespace='menu';structural.systems[0].writable=[];assert.throws(()=>compileGamePause(source(),structural,{}),{code:'SDK_GAME_PAUSE_PERMISSION'});
});
