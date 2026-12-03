/** Preserve the original short replay's rejection and verify terminal cleanup. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {resolve,join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
const [bindingArg,stageArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),exe=resolve(bindingArg,'..',binding.executable),stage=resolve(stageArg);
assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N14/06-save-recovery',attempt);mkdirSync(out);
process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify({version:'native-input-replay/1',events:[[2500,'input:save-recovery',1],[5000,'input:primary-action',1],[7000,'input:save-recovery',2]].flatMap(([atMs,action,value])=>[{atMs,action,value},{atMs:atMs+180,action,value:0}])});
const owner='preview:n14-retirement',reportPath=join(out,'player.json');
const child=spawn(exe,['--package',join(stage,'player.json'),'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(out,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:reportPath})],{cwd:stage,stdio:['pipe','pipe','pipe']});
let stderr='',error=null,forced=false;child.stderr.on('data',b=>stderr+=b);const ended=new Promise(r=>child.once('close',(code,signal)=>r({code,signal}))),client=new NativeGameHostClient(child,owner);
try{await client.ready;for(let i=0;i<55;i++){await client.request('read-state');await new Promise(r=>setTimeout(r,200));}await client.request('close');}catch(e){error=String(e);}
finally{const timer=setTimeout(()=>{forced=true;child.kill()},10000);const exit=await ended;clearTimeout(timer);client.detach();writeFileSync(join(out,'stderr.log'),stderr);assert(!forced);const report=JSON.parse(readFileSync(reportPath));
 const captured=report.failure==='NATIVE_INPUT_REPLAY_REJECTED';if(captured){assert.equal(exit.code,1);assert(report.inputReplay.receipts.some(x=>!x.accepted));assert.equal(report.nativeUiRetirement.status,'completed');assert(Object.values(report.retirement).every(Boolean));assert(!stderr.includes('NATIVE_UI_PAINT_RETIREMENT_REQUIRED'));}
 writeFileSync(join(out,'result.json'),JSON.stringify({status:captured?'PASS_ORIGINAL_REJECTION_AND_RETIREMENT':'NOT_CAPTURED_INPUT_BARRIER',binding:bindingArg,stage,exit,error,forced,failure:report.failure,retirement:report.retirement,ui:report.nativeUiRetirement,inputReplay:report.inputReplay},null,2));console.log(JSON.stringify({out,captured,exit}));
}
