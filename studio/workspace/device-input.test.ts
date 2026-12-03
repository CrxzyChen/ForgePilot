import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import Ajv from 'ajv';
const tape={version:'semantic-input/1',mappingRevision:1,mappingIdentity:'a'.repeat(64),entries:[{tick:1,action:'go',value:0}],truncated:false};
await test('device command schema covers all variants and reserves diagnostic identities',()=>{
 const validate=new Ajv({strict:false}).compile(JSON.parse(readFileSync('schemas/window-control-v1.json','utf8')));
 const device={id:4294967297,generation:1};
 const commands=[...['input-devices','input-record-start','input-record-stop'].map(kind=>({kind})),{kind:'input-rumble',request:{device:{id:1,generation:1},low:0,high:0,milliseconds:0}},{kind:'input-rebind',revision:1,bindings:[['go',['GamepadLeftX']]]},{kind:'input-replay',tape},{kind:'input-inject-pad',event:{kind:'Connected',device}},{kind:'input-inject-pad',event:{kind:'Removed',device}},{kind:'input-inject-pad',event:{kind:'Button',device,button:'South',pressed:true}},{kind:'input-inject-pad',event:{kind:'Axis',device,axis:'LeftX',value:1}},{kind:'input-inject-touch',event:{device,contact:1,phase:'Cancel',position:[0,0]}},{kind:'virtual-keyboard',visible:true}];
 for(const command of commands)assert(validate({version:'window-control/1',window:1,command}),JSON.stringify(validate.errors));
 for(const command of [{kind:'input-inject-pad',event:{kind:'Connected',device:{id:1,generation:1}}},{kind:'input-rumble',request:{device,low:2,high:0,milliseconds:0}},{kind:'input-rebind',revision:0,bindings:[]},{kind:'input-replay',tape:{...tape,extra:true}},{kind:'virtual-keyboard',visible:'yes'}])assert(!validate({version:'window-control/1',window:1,command}));
});
