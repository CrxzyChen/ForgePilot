import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,mkdirSync,cpSync,readdirSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../studio/contracts/save-evolution-debug.ts';
import {SCRIPT_DEBUG_PROGRESS_LOAD,SCRIPT_DEBUG_PROGRESS_COMMAND} from '../studio/contracts/script-debug-progress.ts';
const [runtimeArg,playerArg,sourceArg,slotsArg,attempt]=process.argv.slice(2);assert(runtimeArg&&playerArg&&sourceArg&&slotsArg&&attempt);
const out=resolve('artifacts/engine-product/N16/03-debug-progress-save',attempt);mkdirSync(out);
const root=join(out,'project'),origin=resolve(sourceArg),exe=resolve(runtimeArg),player=resolve(playerArg);
cpSync(origin,root,{recursive:true,filter:p=>!relative(origin,p).split(sep).some(x=>['.aigame','out','.git','.ai','.codex','.agents'].includes(x))});
const sourcePath=join(root,'scripts/save-recovery.ts');let source=readFileSync(sourcePath,'utf8');
const anchor=' const progress=ctx.getGameState<Progress>();';assert(source.includes(anchor));
if(!source.includes('const debugBagCount='))source=source.replace(anchor,anchor+'\n const debugBagCount=progress.bag.length,debugQuestCount=progress.quests.length,debugLastAmount=progress.bag.at(-1)?.amount??0,debugChapter=progress.chapter;\n void [debugBagCount,debugQuestCount,debugLastAmount,debugChapter];\n');writeFileSync(sourcePath,source);
const slots=join(root,'.aigame/local/native-preview-saves');mkdirSync(slots,{recursive:true});cpSync(resolve(slotsArg,'progress.json'),join(slots,'progress.json'));
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');const slotHash=sha(join(slots,'progress.json'));
const tool=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:tool('kernelctl'),worldRuntimePath:exe,playerExecutablePath:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1'});
const call=async(c,a={})=>(await registry.executeAsync(c,a)).data,id=v=>({session:v.snapshot.session,revision:v.snapshot.revision,stop:v.snapshot.stop});
const wait=async(test)=>{const end=Date.now()+120000;while(Date.now()<end){const v=await call('runtime.script_debug.read');if(test(v))return v;await new Promise(r=>setTimeout(r,30));}throw Error('debug pause timeout');};
import {SCRIPT_DEBUG_SAVE,SCRIPT_DEBUG_SAVE_COMMAND} from '../studio/contracts/script-debug-save.ts';
import {SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT as SCRIPT_DEBUG_PROGRESS_CURRENT} from '../studio/contracts/script-debug-progress.ts';

const checks=[],records={};
const save=(v,slot='debug-progress')=>call(SCRIPT_DEBUG_SAVE_COMMAND,{...id(v),version:SCRIPT_DEBUG_SAVE,slot,write:'replace'});
try{
 await call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});const initial=await wait(v=>v.snapshot.state==='paused');
 await assert.rejects(call(SCRIPT_DEBUG_SAVE_COMMAND,{...id(initial),version:SCRIPT_DEBUG_SAVE,slot:'debug-progress'}));
 await assert.rejects(call(SCRIPT_DEBUG_SAVE_COMMAND,{...id(initial),version:'bad',slot:'debug-progress',write:'replace'}));
 await assert.rejects(save(initial,'../escape'));assert.deepEqual(id(await call('runtime.script_debug.read')),id(initial));checks.push('explicit-selection-replace-and-safe-slot-required');
 await call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(initial),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'progress'});const loaded=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.session!==initial.snapshot.session);records.loaded=loaded;
 await assert.rejects(save(initial),e=>e.code==='SCRIPT_DEBUG_STALE_STOP');
 const pending=save(loaded);await assert.rejects(call('runtime.script_debug.step',id(loaded)),e=>e.code==='SCRIPT_DEBUG_BUSY');const result=await pending;records.saved=result;
 assert(result.sessionActive);assert.equal(result.receipt.capturedTick,0);assert.equal(result.receipt.identity.release,loaded.saveEvolution.release);assert.equal(result.receipt.identity.scene_key,'fixture:recovered');assert.deepEqual(id(await call('runtime.script_debug.read')),id(loaded));assert.equal(registry.runtimeSnapshot().tick,0);
 const savedPath=join(slots,'debug-progress.json'),savedHash=sha(savedPath),envelope=JSON.parse(readFileSync(savedPath)),payload=JSON.parse(envelope.payload);assert.equal(envelope.dataVersion,8);assert.equal(payload.version,'native-player-progress-save/1');assert.equal(payload.compatibility.progress.values.bag.length,64);assert.equal(payload.compatibility.progress.values.quests.length,32);assert.equal(payload.compatibility.progress.values.chapter,2);assert.equal(Object.keys(payload).length,4);assert.equal(sha(join(slots,'progress.json')),slotHash);checks.push('migrated-progress-captured-without-tick-or-stack-and-atomic-write');
 await assert.rejects(call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(loaded),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'debug-progress'}),e=>e.code==='SCRIPT_DEBUG_SAVE_VERSION');assert.deepEqual(id(await call('runtime.script_debug.read')),id(loaded));
 await call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(loaded),version:SCRIPT_DEBUG_PROGRESS_CURRENT,slot:'debug-progress'});const reopened=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.session!==loaded.snapshot.session);assert.equal(reopened.progressLoad.version,SCRIPT_DEBUG_PROGRESS_CURRENT);records.reopened=reopened;
 const map=reopened.modules.find(m=>m.source==='scripts/save-recovery.ts'),line=source.split('\n').findIndex(l=>l.includes('void [debugBagCount'))+1,site=map.sites.find(s=>s.line===line);assert(site);
 await call('runtime.script_debug.configure',{...id(reopened),configuration:{breakpoints:[{source:map.source,sourceHash:map.sourceHash,site:site.id}],watches:[]}});await call('runtime.script_debug.continue',id(reopened));const values=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.stop>reopened.snapshot.stop);
 for(const[key,value]of Object.entries({debugBagCount:64,debugQuestCount:32,debugLastAmount:64,debugChapter:2}))assert.equal(values.snapshot.variables.find(v=>v.name===key)?.value,value,key);assert.equal(values.snapshot.tick,0);records.values=values;checks.push('load-v1-stays-strict-v2-resumes-pure-save-live-locals');
 const conflict=save(values);void conflict.catch(()=>{});writeFileSync(sourcePath,source+'\n// pending save conflict\n');try{await assert.rejects(conflict,e=>e.code==='SCRIPT_DEBUG_SOURCE_CHANGED');}finally{writeFileSync(sourcePath,source);}assert.equal(sha(savedPath),savedHash);assert.deepEqual(id(await call('runtime.script_debug.read')),id(values));checks.push('changed-source-before-commit-preserves-slot-and-stop');
 const cancel=save(values,'cancelled');void cancel.catch(()=>{});await call('runtime.stop');await assert.rejects(cancel);assert(!existsSync(join(slots,'cancelled.json')));assert.equal(sha(savedPath),savedHash);checks.push('stop-before-commit-cancels-without-writing');
 await call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});const restarted=await wait(v=>v.snapshot.state==='paused');await save(restarted,'fresh');const fresh=JSON.parse(JSON.parse(readFileSync(join(slots,'fresh.json'))).payload);assert.equal(fresh.compatibility.progress.values.bag.length,0);assert.equal(fresh.compatibility.progress.values.chapter,0);checks.push('new-session-captures-initial-state-without-reusing-old-progress');
 await call('runtime.stop');await registry.retireRuntimeSessions();await NativeSessionHost.shutdownIdleWorkers();
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',checks,records,binaries:{runtime:sha(exe),player:sha(player)},originalSlotUnchanged:sha(join(slots,'progress.json'))===slotHash},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:checks.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',checks,records,error:String(error),stack:error.stack},null,2));throw error;}
finally{await registry.retireRuntimeSessions();registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}
