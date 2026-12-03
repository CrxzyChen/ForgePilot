import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,cpSync,readdirSync} from 'node:fs';
import {resolve,join,dirname,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {prepareNativeProjectDefinition} from '../studio/compiler/native-project-loader.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG,validateSaveEvolutionDebugSelection} from '../studio/contracts/save-evolution-debug.ts';
const [bindingArg,sourceArg,attempt]=process.argv.slice(2);assert(bindingArg&&sourceArg&&attempt);
const out=resolve('artifacts/engine-product/N16/01-save-evolution-debug',attempt);mkdirSync(out);
const binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(exe),binding.sha256);
for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const tool=n=>resolve('target/debug',n+(process.platform==='win32'?'.exe':''));
const copy=(from,to)=>cpSync(from,to,{recursive:true,filter:p=>!relative(from,p).split(sep).some(x=>['.aigame','out','.git','.ai','.codex','.agents'].includes(x))});
const inventory=root=>Object.fromEntries(readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const p=join(e.parentPath,e.name);return[relative(root,p).replaceAll('\\','/'),sha(p)]}).sort());
const checks=[],records={};
try{
 for(const value of [null,true,'native-save-evolution-source-debug/2',{},1])assert.throws(()=>validateSaveEvolutionDebugSelection(value,'native-script-debug/1'),e=>e.code==='SCRIPT_DEBUG_EVOLUTION_SELECTION');
 assert.throws(()=>validateSaveEvolutionDebugSelection(SAVE_EVOLUTION_SOURCE_DEBUG,undefined),e=>e.code==='SCRIPT_DEBUG_EVOLUTION_SELECTION');
 checks.push('unknown-or-non-debug-composition-rejected');
 for(const edition of ['source-v1','source-v2']){
  const root=join(out,edition);copy(resolve(sourceArg,edition),root);const before=inventory(root);
  const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:tool('kernelctl'),worldRuntimePath:exe,playerExecutablePath:tool('ai-game-player'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1'});
  const call=async(c,a={})=>(await registry.executeAsync(c,a)).data;
  const wait=async(test)=>{const end=Date.now()+30000;while(Date.now()<end){const v=await call('runtime.script_debug.read');if(test(v))return v;await new Promise(r=>setTimeout(r,30));}throw Error('debug timeout');};
  const id=v=>({session:v.snapshot.session,revision:v.snapshot.revision,stop:v.snapshot.stop});
  const start=()=>call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});
  try{
   await assert.rejects(call('runtime.script_debug.start'),e=>e.code==='NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED');
   await assert.rejects(call('runtime.start',{ticks:1,continuous:false}),e=>e.code==='NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED');
   await start();const first=await wait(v=>v.snapshot.state==='paused');assert.equal(first.snapshot.tick,0);assert.equal(registry.runtimeSnapshot().tick,0);
   const prepared=prepareNativeProjectDefinition(root);assert.equal(first.projectRevision,prepared.command.project_revision);
   assert.equal(first.saveEvolution.version,SAVE_EVOLUTION_SOURCE_DEBUG);assert.equal(first.saveEvolution.release,prepared.saveEvolution.release);assert.equal(first.saveEvolution.persistence,'ordinary-application-only');
   assert.equal(first.snapshot.source,'scripts/character-review.ts');
   const path=join(root,first.snapshot.source),source=readFileSync(path,'utf8'),line=source.split('\n').findIndex(s=>s.includes('const hideHeld='))+1;
   const map=first.modules.find(m=>m.source===first.snapshot.source),site=map.sites.find(s=>s.line===line);assert(site);
   await call('runtime.script_debug.configure',{...id(first),configuration:{breakpoints:[{source:map.source,sourceHash:map.sourceHash,site:site.id}],watches:[]}});
   await call('runtime.script_debug.continue',id(first));const second=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.stop>first.snapshot.stop);
   assert.equal(second.snapshot.site.line,line);assert.equal(second.snapshot.variables.find(v=>v.name==='held').value,false);
   await call('runtime.script_debug.step',id(second));const third=await wait(v=>v.snapshot.state==='paused'&&v.snapshot.stop>second.snapshot.stop);
   assert.equal(third.snapshot.tick,0);assert.equal(third.snapshot.variables.find(v=>v.name==='hideHeld').value,false);assert.equal(registry.runtimeSnapshot().tick,0);
   await assert.rejects(call('runtime.save',{slot:'progress'}),e=>e.code==='SCRIPT_DEBUG_COMMAND');
   writeFileSync(path,source+'\n// changed source\n');await assert.rejects(call('runtime.script_debug.continue',id(third)),e=>e.code==='SCRIPT_DEBUG_SOURCE_CHANGED');writeFileSync(path,source);
   const manifestPath=join(root,'scripts/runtime.json'),manifestBytes=readFileSync(manifestPath),manifest=JSON.parse(manifestBytes);manifest.save_evolution.release+='-edited';writeFileSync(manifestPath,JSON.stringify(manifest));
   await assert.rejects(call('runtime.script_debug.continue',id(third)),e=>e.code==='SCRIPT_DEBUG_SOURCE_CHANGED');writeFileSync(manifestPath,manifestBytes);
   await start();const restarted=await wait(v=>v.snapshot.state==='paused');assert.notEqual(restarted.snapshot.session,first.snapshot.session);assert.equal(restarted.configuration.breakpoints.length,0);
   await assert.rejects(call('runtime.script_debug.step',id(first)),e=>e.code==='SCRIPT_DEBUG_STALE_STOP');
   records[edition]={first,second,third,restarted};
   await call('runtime.stop');await registry.retireRuntimeSessions();
   checks.push(edition+'-actual-source-locals-uncommitted-step-release-source-conflict-recompile-and-retirement');
  }finally{await registry.retireRuntimeSessions();registry.dispose();}
  const slots=join(out,edition+'-slots');mkdirSync(slots);writeFileSync(join(slots,'original.json'),'untouched original slot');const originalSlots=inventory(slots);
  const host=await NativeSessionHost.open(root,exe,{observe:true,scriptDebug:'native-script-debug/1',saveEvolutionDebug:SAVE_EVOLUTION_SOURCE_DEBUG,persistence:{root:slots,gameId:'n16:proof'}});
  try{
   for(const op of [()=>host.savePersistent('original'),()=>host.loadPersistent('original'),()=>host.checkpoint()])await assert.rejects(op(),e=>e.code==='SCRIPT_DEBUG_RESTART_REQUIRED');
   assert.deepEqual(inventory(slots),originalSlots);
  }finally{await host.close();}
  assert.deepEqual(inventory(root),before);checks.push(edition+'-no-save-load-checkpoint-or-original-source-mutation');
 }
 await NativeSessionHost.shutdownIdleWorkers();
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',checks,records,binding:bindingArg},null,2)+'\n');console.log(JSON.stringify({status:'PASS',out,cases:checks.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',checks,records,error:String(error),stack:error.stack},null,2));throw error;}
