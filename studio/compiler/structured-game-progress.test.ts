import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compileGameFlow} from './native-game-flow.ts';
import {validNativeGameFlowTransfer} from '../contracts/native-game-flow.ts';
import {validProgressValues,validStructuredGameFlow} from '../contracts/structured-game-progress.ts';
const number={kind:'number'};
const item={kind:'record',fields:{id:{kind:'string',max_bytes:64},quantity:number,equipped:{kind:'boolean'}}};
const source=()=>structuredClone({version:'native-game-flow/2',schema:'game:progress/2',system:'game:owner',fields:{inventory:{shape:{kind:'array',max_items:128,items:item},default:[],carry_on_restart:true},quests:{shape:{kind:'array',max_items:64,items:{kind:'record',fields:{id:{kind:'string',max_bytes:64},done:{kind:'boolean'},goals:{kind:'array',max_items:8,items:number}}}},default:[],carry_on_restart:false}}});
const values=()=>({inventory:Array.from({length:64},(_,i)=>({id:'item:'+i,quantity:i+1,equipped:i===0})),quests:Array.from({length:32},(_,i)=>({id:'quest:'+i,done:i%2===0,goals:[1,2,3,4]}))});
await test('structured progress explicit source, workload and transfer are admitted together',()=>{
 const s=source();assert.deepEqual(compileGameFlow(s,'native-persistence-mailbox/2',[{id:'game:owner'}]),s);assert(validProgressValues(values()));
 for(const mode of ['continue','restart','new_game'])assert(validNativeGameFlowTransfer({version:'native-game-flow-transfer/2',schema:s.schema,signature:'a'.repeat(64),mode,values:mode==='new_game'?{}:values()}));
 assert.throws(()=>compileGameFlow(s,'native-persistence-mailbox/1',[{id:'game:owner'}]));assert.throws(()=>compileGameFlow(s,'native-persistence-mailbox/2',[]));
});
await test('structured progress rejects unknown schema fields, incompatible defaults and implicit version promotion',()=>{
 for(const mutate of [(s:ReturnType<typeof source>)=>Reflect.set(s,'extra',1),(s:ReturnType<typeof source>)=>Reflect.set(s.fields.inventory,'kind','string'),(s:ReturnType<typeof source>)=>s.fields.inventory.shape.max_items=257,(s:ReturnType<typeof source>)=>Reflect.set(s.fields.inventory.shape.items.fields,'extra',{kind:'null'}),(s:ReturnType<typeof source>)=>Reflect.set(s.fields.inventory,'default',[{id:'x',quantity:'1',equipped:false}]),(s:ReturnType<typeof source>)=>Reflect.set(s.fields.inventory,'default',[{id:'x'.repeat(65),quantity:1,equipped:false}]),(s:ReturnType<typeof source>)=>s.version='native-game-flow/1']){const s=source();mutate(s);assert(!validStructuredGameFlow(s));}
 const s=source();Reflect.set(s.fields.inventory,'default',values().inventory);assert(validStructuredGameFlow(s));
});
await test('structured progress rejects cycles, holes, hidden/symbol/extra array fields, prototypes and unsafe values',()=>{
 const cycle:Record<string,unknown>={};cycle.x=cycle;const hole=Array(1),extra=Object.assign([],{x:1});const symbol:Record<symbol,unknown>={};symbol[Symbol()]=1;const hidden={};Object.defineProperty(hidden,'x',{value:1});
 for(const bad of [null,undefined,NaN,Infinity,9007199254740992,()=>0,new Date(),Object.create({x:1}),cycle,hole,extra,symbol,hidden,'\ud800'])assert(!validProgressValues({x:bad}),String(bad));
 assert(!validProgressValues(JSON.parse('{"__proto__":1}')));assert(validProgressValues(Object.assign(Object.create(null),{x:1})));
});
await test('structured progress separately bounds array elements, nodes, depth, text and encoded bytes',()=>{
 assert(validProgressValues({a:Array(256).fill(0),b:Array(256).fill(0),c:Array(256).fill(0),d:Array(256).fill(0)}));
 assert(!validProgressValues({a:Array(256).fill(0),b:Array(256).fill(0),c:Array(256).fill(0),d:Array(256).fill(0),e:[0]}));
 const item={a:0,b:0,c:0,d:0};assert(!validProgressValues({a:Array(256).fill(item),b:Array(256).fill(item),c:Array(256).fill(item),d:Array(256).fill(item)}));
 assert(!validProgressValues({a:'汉'.repeat(2700),b:'汉'.repeat(2700),c:'汉'.repeat(2700),d:'汉'.repeat(2700),e:'x'.repeat(400)}));
 const large=Object.fromEntries(Array.from({length:12},(_,i)=>['f'+i,0.12345678901234568]));assert(!validProgressValues({a:Array(256).fill(large)}));
 let deep:unknown=0;for(let i=0;i<8;i++)deep=[deep];assert(!validProgressValues({x:deep}));
 const transfer={version:'native-game-flow-transfer/2',schema:'game:progress/2',signature:'a'.repeat(64),mode:'new_game',values:values()};assert(!validNativeGameFlowTransfer(transfer));assert(!validNativeGameFlowTransfer({...transfer,mode:'continue',version:'native-game-flow/2'}));
});

await test('structured data capacity is independent of the old scalar converter estimate',()=>{
 const items=Array.from({length:256},()=>({id:'item',count:1}));assert(validProgressValues({a:items,b:items,c:items}));
});
