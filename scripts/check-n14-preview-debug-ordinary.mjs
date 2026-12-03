import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../studio/workspace/native-texture-preparation.ts';
const [root,out,bindingPath]=process.argv.slice(2).map(p=>resolve(p));mkdirSync(out,{recursive:true});
const binding=JSON.parse(readFileSync(bindingPath)),executable=resolve(dirname(bindingPath),binding.executable),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(executable),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),observation=join(out,'observation');mkdirSync(observation);
process.env.AIGAME_NATIVE_PREVIEW_OBSERVATION=JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:observation});
const binary=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const ledgers=[],records={},checks=[];
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:binary('kernelctl'),worldRuntimePath:binary('game-runtime'),playerExecutablePath:executable,uiFontPath,runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1',nativeCommitCollection:{version:'studio-commit-collection/1',retired:r=>ledgers.push(r)}});
const call=async(c,a={})=>(await registry.executeAsync(c,a)).data;
const bounded=async(p,label)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout '+label)),120000)})]);}finally{clearTimeout(timer)}};
try{
 const source={version:'studio-source-handoff/1',projectRoot:root,files:['scripts/debug.ts','scripts/runtime.json'].map(path=>({path,hash:sha(join(root,path))}))};
 const controlled=await call('runtime.start',{source,ticks:1,continuous:false,recordInputs:true});assert.equal(controlled.tick,1);
 const started=await bounded(call('player.preview.start',{source}),'Studio start');assert.equal(started.status,'running');assert(ledgers.length>0&&ledgers.every(r=>r.closed&&r.status==='COMPLETE'));assert.equal(registry.runtimeSnapshot().status,'stopped');
 await assert.rejects(call('runtime.start',{}),e=>e.code==='NATIVE_PREVIEW_OWNS_GAME');await assert.rejects(call('debug.watch.set',{path:'x'}),e=>e.code==='NATIVE_PREVIEW_OWNS_GAME');
 const paused=await call('player.preview.pause');const step=await call('player.preview.step');assert.equal(step.tick,paused.tick+1);await call('player.preview.resume');await delay(450);
 const restarted=await bounded(call('player.preview.restart',{source}),'Studio restart');assert.notEqual(restarted.owner,started.owner);assert.equal(restarted.projectRevision,started.projectRevision);await delay(450);
 const stopped=await call('player.preview.stop');assert(stopped.processRetired&&!stopped.forced);records.studio={started,paused,step,restarted,stopped};checks.push('saved-authored-source-control-to-ordinary-transfer-exclusive-pause-step-restart-and-close');
 const pending=call('player.preview.start',{source}).then(value=>({value}),e=>({code:e.code}));const cancelled=await call('player.preview.stop');const result=await pending;assert.equal(result.code,'NATIVE_PREVIEW_CANCELLED');assert(cancelled.processRetired);records.cancel={result,cancelled};checks.push('ordinary-preparation-cancel-retires-without-late-revival');
 await call('player.preview.start',{source});await delay(450);await registry.retireRuntimeSessions();await assert.rejects(call('runtime.start'),e=>e.code==='WORKSPACE_CLOSED');await assert.rejects(call('player.preview.start'),e=>e.code==='WORKSPACE_CLOSED');checks.push('workspace-awaits-active-ordinary-retirement-and-rejects-late-work');
 const stage=join(out,'exported');mkdirSync(stage);let worker;
 const prepared=await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable,uiFontPath,purpose:'preview',source}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),'export');await worker.terminate();assert.equal(prepared.projectRevision,started.projectRevision);
 const packagePath=join(stage,'player.json');await prepareNativeTextures(executable,packagePath);const owner='preview:n14-debug';
 const child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(out,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
 let stderr='';child.stderr.on('data',b=>{stderr+=b});const exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal}))),client=new NativeGameHostClient(child,owner);
 try{await bounded(client.ready,'Player ready');await delay(600);const paused=await client.request('pause'),step=await client.request('step');assert.equal(step.state.tick,paused.state.tick+1);await client.request('resume');await delay(400);await client.request('close');assert.deepEqual(await bounded(exit,'Player close'),{code:0,signal:null});records.player={paused,step};}
 finally{if(child.exitCode===null)child.stdin.end();writeFileSync(join(out,'player.log'),stderr)}
 checks.push('same-authored-source-exported-ordinary-Player-controls-and-retirement');
 const reports=readdirSync(observation).filter(p=>p.endsWith('.json')).map(p=>({path:p,...JSON.parse(readFileSync(join(observation,p)))}));assert.equal(reports.length,4);for(const report of reports){assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));}
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,checks,source,binding:binding.sha256,records,ledgers:ledgers.map(r=>({status:r.status,closed:r.closed,omitted:r.omitted})),observations:reports.map(r=>({path:r.path,frames:r.framesPresented,retirement:r.retirement})),scope:'Ordinary functional paths, cancellation and ownership; no performance/device qualification.'},null,2));console.log(JSON.stringify({status:'PASS',out,checks:checks.length}));
}catch(e){writeFileSync(join(out,'failure.json'),JSON.stringify({checks,records,error:String(e),stack:e.stack},null,2));throw e;}
finally{await registry.retireRuntimeSessions();registry.dispose();}
