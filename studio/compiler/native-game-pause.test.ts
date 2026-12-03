import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileGamePause } from './native-game-pause.ts';
import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
const source = {version:'native-game-pause/1',owner:'game:menu',systems:{'game:menu':'control','game:play':'gameplay'},actions:{'input:menu':'control','input:move':'gameplay'},events:{'game:notice':'gameplay'}};
const program = {systems:[{id:'game:menu',module:'game:module',export:'menu',object_namespace:null,writable:[{object:'object:menu',component:'instance:state'}]},{id:'game:play',module:'game:module',export:'play',object_namespace:null,writable:[]}],input_actions:{'input:menu':'number','input:move':'number'},components:[[{object:'object:menu',component:'instance:state'},{component_type:'game:menu',value:{n:0}}]]} as Pick<NativeOpenCommand,'systems'|'components'|'input_actions'>;
await test('game-pause compiler preserves opt-in and exact bounded source, domain and combination admission',()=>{
  assert.equal(compileGamePause(undefined,program,{}),undefined);
  assert.deepEqual(compileGamePause(source,program,{}),source);
  for(const v of [null,{...source,version:'native-game-pause/2'},{...source,extra:true},{...source,owner:'game:play'},{...source,actions:{}},{...source,systems:{...source.systems,'game:extra':'control'}},{...source,events:{'engine:physics':'gameplay'}},{...source,events:Object.fromEntries(Array.from({length:257},(_,i)=>['game:e'+i,'gameplay']))}]) assert.throws(()=>compileGamePause(v,program,{}));
  for(const key of ['activity','physics_residency','persistence_regions','network'])assert.throws(()=>compileGamePause(source,program,{[key]:{}}));
  const overlap=structuredClone(program);overlap.systems[1].writable=overlap.systems[0].writable;assert.throws(()=>compileGamePause(source,overlap,{}));
  const authority=structuredClone(program);authority.systems[0].object_namespace='object';assert.throws(()=>compileGamePause(source,authority,{}));
  const server=structuredClone(program);server.components[0][1].component_type='audio:voice';assert.throws(()=>compileGamePause(source,server,{}));
  const vector=structuredClone(program);vector.input_actions['input:move']='vec2';assert.throws(()=>compileGamePause(source,vector,{}));
});
