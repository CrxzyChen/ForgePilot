import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validWindowResult} from '../../contracts/window-control.ts';
const state={version:'window-state/1',display:{id:1,monitor:1,size:[800,600],scale:1.5,generation:2},view:'ViewId(1)',session:'session',tick:4,paused:false,closed:false,closing:false,worker:true,renderer:true,text:null};
await test('window result admits independent identities and rejects malformed display facts',()=>{
 assert(validWindowResult({windows:[state,{...state,display:{...state.display,id:2,scale:2},view:'ViewId(2)',session:'second'}]}));
 for(const display of [{...state.display,scale:0},{...state.display,scale:NaN},{...state.display,id:0},{...state.display,size:[1]},{...state.display,generation:-1}])assert(!validWindowResult({...state,display}));
 assert(!validWindowResult({windows:Array(9).fill(state)}));assert(!validWindowResult({windows:[null]}));
});
