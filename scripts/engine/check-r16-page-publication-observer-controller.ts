import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serialize } from 'node:v8';
import { build } from 'esbuild';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { RuntimePublicationEncoder } from '../../studio/workspace/native-runtime-publication.ts';
import { packRuntimeControllerPublication } from '../../studio/workspace/native-runtime-controller-transport.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { createControllerPerformanceProjectFixture } from './controller-performance-project-fixture.ts';
import { runEngineGate } from './evidence.ts';


const base=resolve('artifacts/engine-functional/r16-page-publication-observer-controller');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const preload=join(out,'preload.cjs'),page=join(out,'index.html'),packets=join(out,'packets.bin');
const instrumentation="\ncontextBridge.exposeInMainWorld('observerProbe',{listeners:()=>ipcRenderer.listenerCount('studio:workspace:runtime-state')});";
const source=readFileSync('studio/electron/preload.ts','utf8')+instrumentation;
writeFileSync(join(out,'instrumentation.json'),JSON.stringify({append:instrumentation,productChange:false}));
const preloadBuild=await build({stdin:{contents:source,resolveDir:resolve('studio/electron'),sourcefile:resolve('studio/electron/preload.ts'),loader:'ts'},outfile:preload,bundle:true,platform:'node',format:'cjs',external:['electron'],metafile:true,logLevel:'silent'});
const observerBuild=await build({entryPoints:['studio/workspace/runtime-publication-subscription.ts'],outfile:join(out,'observer.js'),bundle:true,platform:'browser',format:'iife',globalName:'R16Observer',metafile:true,logLevel:'silent'});
writeFileSync(page,`<!doctype html><meta charset="utf-8"><script src="observer.js"></script><script>
window.values=[];window.errors=[];window.calls=0;window.stop=()=>{};
window.addEventListener('error',e=>{window.errors.push(e.error?.message??e.message);e.preventDefault();});
window.start=()=>{window.stop();window.values=[];window.errors=[];window.calls=0;const api=window.aiGameStudio.workspace;
window.stop=R16Observer.subscribeRuntimePublications(fn=>api.onRuntimePublication(fn),async()=>{const r=await api.refreshRuntimePublication();if(!r.ok)throw Error('REFRESH_FAILED');},value=>{window.calls++;if(window.throwOnce){window.throwOnce=false;throw Error('OBSERVER_CONSUMER_FAILURE');}window.values.push(value);});};
</script>`);
const electron=createRequire(import.meta.url)('electron') as string,files=[preload,page,join(out,'observer.js'),join(out,'instrumentation.json')];
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R16','r16-page-publication-observer/1','page-publication-observer-controller','ACTUAL_PAGE_OBSERVER_BINARY_CONTROLLER_AND_REFRESH_NOT_RSS',[
 {id:'prepare-actual-controller-full-delta-stop-reopen-oracles',async run(){const f=createControllerPerformanceProjectFixture(out),host=await NativeSessionHost.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});
  const summary=(generation:number,sequence:number):RuntimeSessionSummary=>({status:'running',sessionId:host.identity!.session as `session:${string}`,executionRevision:host.identity!.revision,tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)});
  try{const encoder=new RuntimePublicationEncoder('immutable-transport');const initial=structuredClone(summary(1,0)),full=packRuntimeControllerPublication(encoder.encode(initial));assert.equal(full.version,'runtime-controller-publication/1');assert.equal((await host.advance([[]])).failure,null);const changed=structuredClone(summary(1,1)),delta=packRuntimeControllerPublication(encoder.encode(changed)),refresh=packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode(changed));
   assert.equal(delta.render.kind,'delta');const stop=encoder.encode({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined});const reopened=structuredClone(summary(2,2)),reopen=packRuntimeControllerPublication(encoder.encode(reopened));
   writeFileSync(packets,serialize({initial,full,changed,delta,refresh,stop,reopened,reopen}));files.push(packets,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{actors:32,actualTicks:1,binaryDelta:true};
  }finally{await host.close();await NativeSessionHost.shutdownIdleWorkers();}
 }},

 {id:'actual-production-preload-complete-callback-lifetimes',async run(){const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[resolve('scripts/engine/r16-page-publication-observer-controller-probe.mjs'),out],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);const timer=setTimeout(()=>child.kill(),90000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));const log=join(out,'process.json'),receipt=join(out,'result.json');writeFileSync(log,JSON.stringify({exit,stdout,stderr}));files.push(log,receipt);const r=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(exit,0,JSON.stringify(r));assert.equal(r.status,'PASS');assert.equal(r.cases.length,8);assert.equal(r.final.listeners,0);return{receipt,cases:r.cases};}}
],[...new Set([...Object.keys(deps.metafile.inputs),...Object.keys(preloadBuild.metafile.inputs),...Object.keys(observerBuild.metafile.inputs)]) , 'scripts/engine/r16-page-publication-observer-controller-probe.mjs','docs/testing/R16-PAGE-PUBLICATION-OBSERVER.json',electron,'target/release/game-runtime.exe'],()=>files);
