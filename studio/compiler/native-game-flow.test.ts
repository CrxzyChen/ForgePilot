import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileGameFlow } from './native-game-flow.ts';
const source = {version:'native-game-flow/1',schema:'game:progress/1',system:'game:owner',fields:{coins:{kind:'number',default:0,carry_on_restart:true}}};
const compile = (v:unknown,persistence:unknown='native-persistence-mailbox/2',systems=[{id:'game:owner'}]) => compileGameFlow(v,persistence,systems);
await test('game-flow source admission preserves opt-in and rejects incompatible permission/schema/budget',()=>{
  assert.equal(compile(undefined),undefined);assert.deepEqual(compile(source),source);
  for(const v of [null,{...source,version:'native-game-flow/2'},{...source,extra:true},{...source,fields:{}},{...source,fields:{x:{kind:'number',default:NaN,carry_on_restart:false}}},{...source,fields:{x:{kind:'string',default:'x'.repeat(65536),carry_on_restart:false}}},{...source,fields:Object.fromEntries(Array.from({length:257},(_,i)=>['f'+i,source.fields.coins]))}]) assert.throws(()=>compile(v));
  assert.throws(()=>compile(source,'native-persistence-mailbox/1'));assert.throws(()=>compile(source,undefined,[]));
});
