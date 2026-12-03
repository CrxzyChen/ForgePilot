import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {nativeMcpClient} from './r10/native-mcp-client.ts';
import type {ScriptDebugView} from '../studio/contracts/script-debug.ts';
const root=resolve(process.argv[2]),out=resolve(process.argv[3]);mkdirSync(out,{recursive:true});
const exe=(name:string)=>resolve('target/debug',name+(process.platform==='win32'?'.exe':''));
const client=nativeMcpClient(root,undefined,process.execPath,{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',root],env:{AIGAME_STUDIO_KERNEL_CLI:exe('kernelctl'),AIGAME_STUDIO_WORLD_RUNTIME:exe('game-runtime'),AIGAME_STUDIO_GAME_RUNTIME:exe('ai-game-player')}});
const wait=async(after=-1)=>{const end=Date.now()+10000;while(Date.now()<end){const v=await client.call('runtime.script_debug.read',{}) as ScriptDebugView;if(v.snapshot.state==='paused'&&v.snapshot.stop>after)return v;await new Promise(r=>setTimeout(r,20));}throw Error('MCP source pause timeout');};
try{
 const tools=await client.listTools();assert.equal(tools.tools.filter(t=>t.name.startsWith('runtime.script_debug.')).length,5);
 await client.call('runtime.script_debug.start',{});const first=await wait();
 const identity={session:first.snapshot.session,revision:first.snapshot.revision,stop:first.snapshot.stop};
 await client.call('runtime.script_debug.step',identity);const second=await wait(first.snapshot.stop);assert.equal(second.snapshot.site!.line,4);
 await client.call('runtime.stop',{});
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases:['actual-MCP-versioned-discovery','source-admission-real-stop-and-step','retirement'],first,second},null,2));
 console.log(JSON.stringify({status:'PASS',out}));
}finally{await client.close();}
