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


const base=resolve('artifacts/engine-functional/r16-relay-object-identity');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const preload=join(out,'preload.cjs'),page=join(out,'index.html'),packets=join(out,'packets.bin');
const instrumentation=`
const channels=[];const NativeChannel=MessageChannel;globalThis.MessageChannel=class extends NativeChannel{constructor(){super();const row={port:this.port1,sent:0,ack:0,closed:0};channels.push(row);const post=this.port1.postMessage.bind(this.port1),close=this.port1.close.bind(this.port1);this.port1.postMessage=(data)=>{if(data?.kind==='state')row.sent=data.serial;post(data);};this.port1.close=()=>{row.closed++;close();};this.port1.addEventListener('message',({data})=>{if(data?.kind==='ack')row.ack=data.serial;});}};
contextBridge.exposeInMainWorld('relayProbe',{work:()=>({channels:channels.length,listeners:ipcRenderer.listenerCount('studio:workspace:runtime-state'),last:channels.length?(({sent,ack,closed})=>({sent,ack,closed}))(channels.at(-1)):null}),corrupt:value=>channels.at(-1).port.postMessage(value)});`;
const source=readFileSync('studio/electron/preload.ts','utf8')+instrumentation;
writeFileSync(join(out,'instrumentation.json'),JSON.stringify({append:instrumentation,productChange:false}));
const preloadBuild=await build({stdin:{contents:source,resolveDir:resolve('studio/electron'),sourcefile:resolve('studio/electron/preload.ts'),loader:'ts'},outfile:preload,bundle:true,platform:'node',format:'cjs',external:['electron'],metafile:true,logLevel:'silent'});
writeFileSync(page,`<!doctype html><meta charset="utf-8"><script>
window.identityRoots=new WeakSet();window.identityChildren=new WeakSet();window.identities=[];window.portMessageCount=0;
window.identityPaths=[['renderSnapshot'],['renderSnapshot','payload'],['renderSnapshot','payload','drawables'],['renderSnapshot','payload','drawables',0],['nativeAudioSnapshot'],['inputAudit']];
window.atPath=(v,path)=>path.reduce((x,k)=>x?.[k],v);
window.noteIdentity=value=>{const nested=window.identityPaths.map(path=>({path,value:window.atPath(value,path)})).filter(r=>r.value&&typeof r.value==='object');const result={rootSame:window.identityRoots.has(value),rootMutable:!Object.isFrozen(value),nested:nested.map(r=>({path:r.path,same:window.identityChildren.has(r.value)}))};window.identities.push(result);return result;};
window.values=[];window.errors=[];window.calls=0;window.captured=[];window.ids=[];window.closedReceiverPorts=0;window.stop=()=>{};
window.addEventListener('error',e=>{window.errors.push(e.error?.message??e.message);e.preventDefault();});
window.addEventListener('message',e=>{if(e.data?.version!=='full-state-relay/1')return;window.ids.push(e.data.id);for(const port of e.ports){window.captured.push(port);port.addEventListener('message',event=>{const value=event.data?.value;if(event.data?.kind!=='state'||!value||typeof value!=='object')return;window.portMessageCount++;window.lastWireValue=value;window.identityRoots.add(value);for(const path of window.identityPaths){const nested=window.atPath(value,path);if(nested&&typeof nested==='object')window.identityChildren.add(nested);}});const close=port.close.bind(port);port.close=()=>{window.closedReceiverPorts++;close();};}if(window.blockHandoff)e.stopImmediatePropagation();});
window.start=()=>{window.stop();window.values=[];window.errors=[];window.calls=0;window.stop=window.aiGameStudio.workspace.onRuntimeState(value=>{window.noteIdentity(value);window.calls++;if(window.throwOnce){window.throwOnce=false;throw Error('CONSUMER_FAILURE');}window.values.push(value);});};
</script>`);
const electron=createRequire(import.meta.url)('electron') as string,files=[preload,page,join(out,'instrumentation.json')];
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R16','r16-relay-object-identity/1','relay-object-identity','ACTUAL_PORT_TO_PUBLIC_CALLBACK_OBJECT_IDENTITY_NOT_RSS',[
 {id:'prepare-actual-controller-full-delta-stop-reopen-oracles',async run(){const f=createControllerPerformanceProjectFixture(out),host=await NativeSessionHost.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});
  const summary=(generation:number,sequence:number):RuntimeSessionSummary=>({status:'running',sessionId:host.identity!.session as `session:${string}`,executionRevision:host.identity!.revision,tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)});
  try{const encoder=new RuntimePublicationEncoder('immutable-transport');const initial=structuredClone(summary(1,0)),full=packRuntimeControllerPublication(encoder.encode(initial));assert.equal(full.version,'runtime-controller-publication/1');assert.equal((await host.advance([[]])).failure,null);const changed=structuredClone(summary(1,1)),delta=packRuntimeControllerPublication(encoder.encode(changed)),refresh=packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode(changed));
   assert.equal(delta.render.kind,'delta');const stop=encoder.encode({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined});const reopened=structuredClone(summary(2,2)),reopen=packRuntimeControllerPublication(encoder.encode(reopened));
   writeFileSync(packets,serialize({initial,full,changed,delta,refresh,stop,reopened,reopen}));files.push(packets,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{actors:32,actualTicks:1,binaryDelta:true};
  }finally{await host.close();await NativeSessionHost.shutdownIdleWorkers();}
 }},

 {id:'actual-production-preload-complete-callback-lifetimes',async run(){const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[resolve('scripts/engine/r16-relay-object-identity-probe.mjs'),out],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);const timer=setTimeout(()=>child.kill(),90000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));const log=join(out,'process.json'),receipt=join(out,'result.json');writeFileSync(log,JSON.stringify({exit,stdout,stderr}));files.push(log,receipt);const r=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(exit,0,JSON.stringify(r));assert.equal(r.status,'PASS');assert.equal(r.cases.length,19);assert.equal(r.final.listeners,0);return{receipt,cases:r.cases};}}
],[...new Set([...Object.keys(deps.metafile.inputs),...Object.keys(preloadBuild.metafile.inputs)]) , 'scripts/engine/r16-relay-object-identity-probe.mjs','docs/testing/R16-RELAY-OBJECT-IDENTITY.json',electron,'target/release/game-runtime.exe'],()=>files);
