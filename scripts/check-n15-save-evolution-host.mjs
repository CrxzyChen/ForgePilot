import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
const [source,attempt]=process.argv.slice(2);
const out=resolve('artifacts/engine-product/N15/06-save-evolution',attempt);mkdirSync(out);
const exe=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const rows=[];
for(const edition of ['source-v1','source-v2']){
 const registry=new StudioCommandRegistry({projectRoot:resolve(source,edition),kernelCliPath:exe('kernelctl'),worldRuntimePath:exe('game-runtime'),playerExecutablePath:exe('ai-game-player'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1'});
 try{
  for(const command of ['runtime.start','runtime.script_debug.start']){
   await assert.rejects(registry.executeAsync(command,command==='runtime.start'?{ticks:1,continuous:false}:{}),e=>e.code==='NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED');
   rows.push({edition,command,status:'PASS',expected:'NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED'});
  }
 }finally{await registry.retireRuntimeSessions();registry.dispose();}
}
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',rows},null,2)+'\n');
console.log(JSON.stringify({status:'PASS',out,cases:rows.length}));
