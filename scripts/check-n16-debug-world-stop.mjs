import assert from 'node:assert/strict';
import {syncBuiltinESMExports} from 'node:module';
import * as childProcess from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,cpSync,existsSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
// Use the same NativeStudioRuntime controller in process to observe exact native writer boundaries.
// The native session still uses its normal worker/process. No fake World or fake writer.
let hook=()=>{};
const realSpawn=childProcess.spawn;
childProcess.default.spawn=(...args)=>{const child=realSpawn(...args);hook(child,args[1]);return child;};syncBuiltinESMExports();
const {StudioCommandRegistry}=await import('../studio/workspace/studio-command-registry.ts');
const {NativeSessionHost}=await import('../studio/workspace/session-host-service.ts');
const [runtime,player,source,attempt]=process.argv.slice(2);assert(runtime&&player&&source&&attempt);
const out=resolve('artifacts/engine-product/N16/04-debug-world-persistence',attempt);mkdirSync(out);const root=join(out,'project'),origin=resolve(source);cpSync(origin,root,{recursive:true,filter:p=>!relative(origin,p).split(sep).some(x=>['.aigame','out','.git','.ai','.codex','.agents'].includes(x))});
const slots=join(root,'.aigame/local/native-preview-saves');mkdirSync(slots,{recursive:true});const tool=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:tool('kernelctl'),worldRuntimePath:resolve(runtime),playerExecutablePath:resolve(player),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeExecution:'native-run-loop/1'});
const call=async(c,a={})=>(await registry.executeAsync(c,a)).data,id=v=>({session:v.snapshot.session,revision:v.snapshot.revision,stop:v.snapshot.stop});
const pause=async()=>{const until=Date.now()+120000;while(Date.now()<until){const v=await call('runtime.script_debug.read');if(v.snapshot.state==='paused')return v;await new Promise(r=>setTimeout(r,25));}throw Error('pause timeout');};
const start=async()=>{await call('runtime.script_debug.start',{saveEvolution:'native-save-evolution-source-debug/1',worldDebug:'native-save-evolution-world-debug/1'});return call('runtime.script_debug.commit_tick',id(await pause()));};
const save=(v,slot)=>call('runtime.script_debug.save_world',{...id(v),version:'native-save-evolution-debug-world-save/1',slot,write:'replace'});
const inactive=()=>assert.rejects(call('runtime.script_debug.read'),e=>e.code==='SCRIPT_DEBUG_SELECTION');
const checks=[],records=[];let stop;
try{
 for(const phase of ['preparing','committed']){
  const v=await start();let triggered=false,closed=false,stopped=false;
  hook=(child,args)=>{if(args?.[0]!=='--save-debug-world')return;child.on('close',()=>{closed=true;});
   if(phase==='preparing')child.stdout.prependListener('data',data=>{if(!triggered&&data.toString().includes('"phase":"prepared"')){triggered=true;stop=call('runtime.stop').then(()=>{stopped=true;assert(closed);});}});
   else{const end=child.stdin.end.bind(child.stdin);child.stdin.end=(...args)=>{const result=end(...args);if(!triggered&&String(args[0]).includes('"commit":true')){triggered=true;stop=call('runtime.stop').then(()=>{stopped=true;assert(closed);});}return result;};}
  };
  const pending=save(v,phase);let result,error;try{result=await pending;}catch(e){error=e.code;}
  records.push({phase,triggered,result,error});assert(triggered,JSON.stringify({phase,result,error}));await stop;assert(stopped&&closed);hook=()=>{};await inactive();
  if(phase==='preparing'){assert.equal(error,'SCRIPT_DEBUG_SAVE_CANCELLED');assert(!existsSync(join(slots,phase+'.json')));}
  else{assert.equal(error,undefined);assert.equal(result.receipt.status,'saved');assert.equal(result.sessionActive,false);assert.equal(JSON.parse(readFileSync(join(slots,phase+'.json'))).dataVersion,9);}
  records.push({phase,triggered,stopped,closed,result,error});checks.push(phase);console.log('PASS',phase);
 }
 const saved=readFileSync(join(slots,'committed.json'));const v=await start();let triggered=false,closed=false;
 hook=(child,args)=>{if(args?.[0]!=='--prepare-debug-world')return;child.on('close',()=>{closed=true;});child.stdout.prependListener('data',()=>{if(!triggered){triggered=true;stop=call('runtime.stop');}});};
 await assert.rejects(call('runtime.script_debug.load_world',{...id(v),version:'native-save-evolution-debug-world-load/1',slot:'committed'}),e=>e.code==='SCRIPT_DEBUG_LOAD_CANCELLED');await stop;hook=()=>{};assert(triggered&&closed);await inactive();assert.deepEqual(readFileSync(join(slots,'committed.json')),saved);checks.push('prepared-load-stop-retires-candidate-and-old-stack');console.log('PASS load cancellation');
 await registry.retireRuntimeSessions();await NativeSessionHost.shutdownIdleWorkers();
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',checks,records,originalSlotUnchanged:true,binaries:Object.fromEntries([runtime,player].map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))},null,2)+'\n');
}catch(e){writeFileSync(join(out,'failure.json'),JSON.stringify({checks,records,error:String(e),stack:e.stack},null,2));throw e;}
finally{hook=()=>{};await registry.retireRuntimeSessions();registry.dispose();await NativeSessionHost.shutdownIdleWorkers();childProcess.default.spawn=realSpawn;syncBuiltinESMExports();}
