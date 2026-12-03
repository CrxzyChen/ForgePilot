import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validNativePersistenceYield } from './native-persistence-input.ts';
import { validNativeGameFlowTransfer } from '../contracts/native-game-flow.ts';
await test('game-flow wire keeps legacy exact keys and admits only bounded versioned scene transfers',()=>{
  const request = {id:'save:0',system:'game:owner',outcome:null,operation:'scene',scene:'scene:b'};
  const transfer={version:'native-game-flow/1',schema:'game:progress/1',signature:'a'.repeat(64),mode:'continue',values:{coins:7}};
  const wire=(p:unknown)=>validNativePersistenceYield({version:'native-persistence-yield/2',remaining_frames:1,pending:[p]},'yield/1',2,1,false,'native-persistence-yield/2');
  assert(wire(request));assert(wire({...request,game_flow:transfer}));
  for(const value of [null,{...transfer,mode:'unknown'},{...transfer,version:'native-game-flow/2'},{...transfer,values:{coins:{handle:1}}},{...transfer,mode:'new_game'},{...transfer,values:{name:'x'.repeat(65536)}}]){assert(!validNativeGameFlowTransfer(value));assert(!wire({...request,game_flow:value}));}
  assert(!wire({...request,extra:true}));assert(!wire({...request,operation:'save',slot:'slot',game_flow:transfer}));
});
