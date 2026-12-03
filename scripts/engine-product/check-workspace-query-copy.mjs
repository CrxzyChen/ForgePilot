/** Actual current SDK runtime plus saved query ownership behavior. */
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, transform } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/runtime-host/native-session-host.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-WORKSPACE-QUERY-COPY.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
assert.equal(hashFile(before.snapshot),before.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/workspace-query-copy-'));
let source=(await transform(readFileSync(before.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
source=source.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(before.source),p)).href));
const oracle=join(out,'before.mjs');writeFileSync(oracle,source);const Old=(await import(pathToFileURL(oracle).href)).StudioCommandRegistry;
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-fqan6j/prepared.json',prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
const dependencies=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const artifacts=[oracle],inputs=[...Object.keys(dependencies.metafile.inputs),contract,spec.before,before.snapshot,preparedPath,prepared.runtime.path];
function fixture(name,Registry){const root=join(out,name);for(const[p,h]of Object.entries(prepared.projectHashes)){assert.equal(hashFile(p),h);const sub=relative(prepared.project,p);assert(!sub.startsWith('..')&&!sub.includes(':'));const dest=join(root,sub);mkdirSync(dirname(dest),{recursive:true});copyFileSync(p,dest);inputs.push(p);}return{root,registry:new Registry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:prepared.runtime.path,playerExecutablePath:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})};}
const old=fixture('before',Old),current=fixture('current',StudioCommandRegistry);
async function counted(run){const clone=globalThis.structuredClone;let traversals=0;globalThis.structuredClone=(value,...args)=>{if(value?.backend==='game-runtime'&&value.renderSnapshot||value?.runtime?.backend==='game-runtime'&&value.runtime.renderSnapshot)traversals++;return clone(value,...args);};try{return{value:await run(),traversals};}finally{globalThis.structuredClone=clone;}}
try{
  for(const f of [old,current]){const started=await f.registry.executeAsync('runtime.start',{ticks:1,continuous:false,seed:1801,recordInputs:false});assert.equal(started.data.tick,1);assert(started.data.renderSnapshot.payload.drawables.length>1100);}
  await runEngineGate('N08','engine-product-development/1','workspace-query-copy','DETACHED_QUERY_RUNTIME_COPY_REUSE_NOT_WINDOW_QUALIFICATION',[
    {id:'actual-current-runtime-single-waiter-removes-only-second-large-clone',async run(){
      const a=await counted(()=>old.registry.querySnapshot()),b=await counted(()=>current.registry.querySnapshot());assert.equal(a.traversals,2);assert.equal(b.traversals,1);
      assert.equal(a.value.runtime.tick,b.value.runtime.tick);assert.equal(a.value.runtime.renderSnapshot.payload.drawables.length,b.value.runtime.renderSnapshot.payload.drawables.length);
      const snapshot=current.registry.snapshot();const originalId=snapshot.runtime.renderSnapshot.payload.drawables[0].id,commandCount=snapshot.commands.length;
      b.value.runtime.tick=-1;b.value.runtime.renderSnapshot.payload.drawables[0].id='render:mutated';b.value.commands.length=0;b.value.files.length=0;
      const fresh=await current.registry.querySnapshot();assert.equal(fresh.runtime.tick,1);assert.equal(fresh.runtime.renderSnapshot.payload.drawables[0].id,originalId);assert.equal(fresh.commands.length,commandCount);assert(fresh.files.length>0);
      const native=await current.registry.executeAsync('runtime.read_state',{});assert.equal(native.data.tick,1);assert.equal(native.data.renderSnapshot.payload.drawables[0].id,originalId);
      return{beforeLargeClones:a.traversals,afterLargeClones:b.traversals,drawables:fresh.runtime.renderSnapshot.payload.drawables.length,callerRuntimeAndMetadataIsolated:true};
    }},
    {id:'concurrent-readers-fresh-completed-queries-and-synchronous-snapshots-remain-independent',async run(){
      const rows=[];for(const f of [old,current]){
        const raw=f.registry.snapshot.bind(f.registry);let calls=0;f.registry.snapshot=()=>{calls++;return raw();};
        const group=await counted(()=>Promise.all(Array.from({length:3},()=>f.registry.querySnapshot())));assert.equal(calls,1);assert.equal(group.traversals,4);
        group.value[0].runtime.tick=-1;group.value[0].runtime.renderSnapshot.payload.drawables.length=0;group.value[0].commands.length=0;assert.equal(group.value[1].runtime.tick,1);assert(group.value[1].runtime.renderSnapshot.payload.drawables.length>1100);assert(group.value[1].commands.length>0);
        writeFileSync(join(f.root,'scripts/query-fresh.txt'),'new');const next=await f.registry.querySnapshot();assert.equal(calls,2);assert(next.files.some(x=>x.path==='scripts/query-fresh.txt'));
        const sync=raw();sync.runtime.tick=-2;assert.equal(raw().runtime.tick,1);rows.push({name:relative(out,f.root),sharedCalls:1,concurrentLargeClones:group.traversals,independent:true});f.registry.snapshot=raw;
      }
      return{rows};
    }},
    {id:'disposing-pending-query-rejects-completion-and-new-queries',async run(){
      for(const f of [old,current]){await f.registry.executeAsync('runtime.stop',{});const pending=f.registry.querySnapshot();f.registry.dispose();await assert.rejects(pending,e=>e.code==='WORKSPACE_CLOSED');await assert.rejects(f.registry.querySnapshot(),e=>e.code==='WORKSPACE_CLOSED');}
      return{owners:2,closedOwnerRejected:true};
    }},
  ],inputs,()=>artifacts);
}finally{for(const f of [old,current]){try{await f.registry.executeAsync('runtime.stop',{});}catch{/* Already closed owner. */}f.registry.dispose();}await NativeSessionHost.shutdownIdleWorkers();}
