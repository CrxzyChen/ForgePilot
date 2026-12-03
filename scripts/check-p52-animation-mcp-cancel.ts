import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const output=mkdtempSync(resolve('artifacts/p52-animation-mcp-cancel-'));
const root=JSON.parse(readFileSync(process.argv[2],'utf8')).root;
const recipe=JSON.parse(readFileSync(join(root,'animations/lod/strip.bone-lod.json'),'utf8'));
const command='animation.bone_lod.inspect',input=recipe.inspection;
const original=readFileSync(join(root,input.path));
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
const expected=registry.execute(command,input).data;registry.dispose();
const child=spawn(process.execPath,[resolve('studio/server/engine-mcp-server.ts'),'--project',root],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,AIGAME_STUDIO_KERNEL_CLI:resolve('target/debug/kernelctl.exe'),AIGAME_STUDIO_ASSET_BROKER_URL:'',AIGAME_STUDIO_ASSET_BROKER_TOKEN:''}});
type Message = {id?:number;method?:string;params?:{progressToken?:string};error?:unknown;result?:{isError?:boolean;structuredContent?:unknown}};
const messages:Message[]=[];let stderr='';
child.stderr.on('data',b=>stderr+=b);
const lines=createInterface({input:child.stdout});
const send=(message:object)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
let cancelled=false;
lines.on('line',line=>{
  const message=JSON.parse(line);messages.push(message);
  if(message.method==='notifications/progress'&&message.params?.progressToken==='first'&&!cancelled){
    cancelled=true;
    send({method:'notifications/cancelled',params:{requestId:1,reason:'P52 cancellation acceptance'}});
    send({id:2,method:'ping'});
  }
});
async function until(predicate:()=>boolean){
  const deadline=Date.now()+25000;
  while(!predicate()){
    if(child.exitCode!==null)throw Error('MCP exited: '+stderr);
    assert(Date.now()<deadline,'MCP timeout: '+stderr);
    await new Promise(r=>setTimeout(r,10));
  }
}
try {
  send({id:1,method:'tools/call',params:{name:command,arguments:input,_meta:{progressToken:'first'}}});
  await until(()=>messages.some(m=>m.id===2));
  assert(cancelled);
  send({id:3,method:'tools/call',params:{name:command,arguments:input,_meta:{progressToken:'retry'}}});
  await until(()=>messages.some(m=>m.id===3));
  const retry=messages.find(m=>m.id===3)!;
  assert(!retry.error&&retry.result&&!retry.result.isError,JSON.stringify(retry));
  assert.deepEqual(retry.result.structuredContent,expected);
  assert(!messages.some(m=>m.id===1),'Cancelled request delivered late response');
  assert(messages.some(m=>m.method==='notifications/progress'&&m.params?.progressToken==='retry'));
  send({id:4,method:'tools/call',params:{name:command,arguments:{}}});
  await until(()=>messages.some(m=>m.id===4));
  const invalid=messages.find(m=>m.id===4)!;
  assert(invalid.result?.isError);
  const diagnostic=invalid.result.structuredContent as {code:string;details:unknown[]};
  assert(diagnostic.code.startsWith('ANIMATION_'),JSON.stringify(diagnostic));
  assert(Array.isArray(diagnostic.details)&&diagnostic.details.length>0);
  assert.deepEqual(readFileSync(join(root,input.path)),original);
  writeFileSync(join(output,'result.json'),JSON.stringify({passed:true,command,progress:true,pingDuringCancellation:true,retryParity:true,noLateResponse:true,noSourceWrite:true},null,2));
  console.log('PASS real MCP animation cancellation/progress/retry: '+output);
} finally {
  child.stdin.end();
  const timeout=setTimeout(()=>child.kill(),3000);
  if(child.exitCode===null)await new Promise(r=>child.once('exit',r));
  clearTimeout(timeout);lines.close();
}
