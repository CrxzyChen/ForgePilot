import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,cpSync,readdirSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../studio/contracts/save-evolution-debug.ts';
import {SCRIPT_DEBUG_PROGRESS_LOAD,SCRIPT_DEBUG_PROGRESS_COMMAND} from '../studio/contracts/script-debug-progress.ts';
const [runtimeArg,playerArg,sourceArg,slotsArg,attempt]=process.argv.slice(2);assert(runtimeArg&&playerArg&&sourceArg&&slotsArg&&attempt);
const out=resolve('artifacts/engine-product/N16/02-debug-progress-load',attempt);mkdirSync(out);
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
const checks=[],records={};
try{
 await call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});const old=await wait(v=>v.snapshot.state==='paused');records.old=old;
 await assert.rejects(call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(old),version:'bad',slot:'progress'}),e=>e.code==='SCRIPT_DEBUG_PROGRESS_SELECTION');
 await assert.rejects(call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(old),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'../progress'}),e=>e.code==='SCRIPT_DEBUG_PROGRESS_SELECTION');
 await assert.rejects(call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(old),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'missing'}));
 assert.deepEqual(id(await call('runtime.script_debug.read')),id(old));checks.push('invalid-selection-slot-and-missing-save-preserve-old-stop');
 const changedSource=call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(old),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'progress'});void changedSource.catch(()=>{});
 writeFileSync(sourcePath,source+'\n// Source changed while load admission is pending.\n');
 try{await assert.rejects(changedSource,e=>e.code==='SCRIPT_DEBUG_SOURCE_CHANGED');assert.deepEqual(id(await call('runtime.script_debug.read')),id(old));}
 finally{writeFileSync(sourcePath,source);}
 checks.push('changed-saved-source-rejects-load-and-preserves-old-stop');
 const pending=call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(old),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'progress'});
 await assert.rejects(call('runtime.script_debug.step',id(old)),e=>e.code==='SCRIPT_DEBUG_BUSY');
 await pending;const loaded=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.session!==old.snapshot.session);records.loaded=loaded;
 assert.equal(loaded.progressLoad.version,SCRIPT_DEBUG_PROGRESS_LOAD);assert.equal(loaded.progressLoad.from.release.endsWith('release-1'),true);assert.equal(loaded.progressLoad.to.release.endsWith('release-2'),true);
 assert.equal(loaded.progressLoad.to.scene_key,'fixture:recovered');assert.equal(loaded.snapshot.tick,0);assert.equal(loaded.configuration.breakpoints.length,0);assert.equal(registry.runtimeSnapshot().tick,0);
 await assert.rejects(call('runtime.script_debug.step',id(old)),e=>e.code==='SCRIPT_DEBUG_STALE_STOP');
 const map=loaded.modules.find(m=>m.source==='scripts/save-recovery.ts'),line=source.split('\n').findIndex(l=>l.includes('void [debugBagCount'))+1,site=map.sites.find(s=>s.line===line);assert(site);
 await call('runtime.script_debug.configure',{...id(loaded),configuration:{breakpoints:[{source:map.source,sourceHash:map.sourceHash,site:site.id}],watches:[]}});
 await call('runtime.script_debug.continue',id(loaded));const values=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.stop>loaded.snapshot.stop);records.values=values;
 for(const [key,value]of Object.entries({debugBagCount:64,debugQuestCount:32,debugLastAmount:64,debugChapter:2}))assert.equal(values.snapshot.variables.find(v=>v.name===key)?.value,value,key);
 assert.equal(values.snapshot.tick,0);assert.equal(registry.runtimeSnapshot().tick,0);checks.push('actual-application-migration-new-session-live-locals-and-stale-stop');
 await call('runtime.script_debug.step',id(values));const stepped=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.stop>values.snapshot.stop);records.stepped=stepped;
 await assert.rejects(call('runtime.save',{slot:'progress'}),e=>e.code==='SCRIPT_DEBUG_COMMAND');
 assert.equal(sha(join(slots,'progress.json')),slotHash);assert.deepEqual(readdirSync(slots).filter(p=>!p.endsWith('.lock')),['progress.json']);for(const p of readdirSync(slots).filter(p=>p.endsWith('.lock')))assert.equal(readFileSync(join(slots,p)).length,0);checks.push('step-and-original-save-refusal-slot-unchanged');
 const pendingCancel=call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(stepped),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'progress'});void pendingCancel.catch(()=>{});
 await new Promise(r=>setTimeout(r,10));await call('runtime.stop');await assert.rejects(pendingCancel,e=>['SCRIPT_DEBUG_LOAD_CANCELLED','NATIVE_LIFECYCLE_CANCELLED','SCRIPT_DEBUG_SELECTION'].includes(e.code));
 await assert.rejects(call('runtime.script_debug.read'),e=>e.code==='SCRIPT_DEBUG_SELECTION');
 await call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});const restarted=await wait(v=>v.snapshot.state==='paused');assert.equal(restarted.progressLoad,undefined);records.restarted=restarted;
 checks.push('stop-cancels-load-and-restart-does-not-reuse-candidate');
 await call('runtime.stop');await registry.retireRuntimeSessions();await NativeSessionHost.shutdownIdleWorkers();
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',checks,records,binaries:{runtime:sha(exe),player:sha(player)},originalSlotUnchanged:sha(join(slots,'progress.json'))===slotHash},null,2)+'\n');
 console.log(JSON.stringify({status:'PASS',out,cases:checks.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',checks,records,error:String(error),stack:error.stack},null,2));throw error;}
finally{await registry.retireRuntimeSessions();registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}
