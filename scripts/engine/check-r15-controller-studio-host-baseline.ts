import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-host-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-host-baseline/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
await runEngineGate('R15','r15-render-animation/1','controller-studio-host-baseline','BASELINE',[
  {id:'fresh-full-controller-project-actual-direct-and-worker-render-ports-are-explicitly-unavailable',async run(){
    const f=createControllerProjectFixture(out),rows:Array<{host:string;code:string;message:string}>=[];
    try{for(const kind of ['direct','worker']){
      const open=()=>kind==='direct'?NativeProjectSession.open(f.root,runtime,{render:true}):NativeSessionHost.open(f.root,runtime,{render:true});
      await assert.rejects(open,(e:any)=>{rows.push({host:kind,code:e.code,message:e.message});return e.code==='NATIVE_CONTROLLER_RENDER_UNAVAILABLE';});
    }}finally{await NativeSessionHost.shutdownIdleWorkers();}
    const raw=join(out,'rejections.json');writeFileSync(raw,JSON.stringify({rows,source:'native-animation-clocks/7',actors:32,skins:128,
      scope:'Actual fresh fully compiled controller resource/scene, Runtime already supports headless source7; normal render factory remains absent.'},null,2));files.push(raw);
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{raw,hosts:rows,headless:'IMPLEMENTED',normalViewport:'UNAVAILABLE',player:'UNAVAILABLE'};
  }}
],['scripts/engine/check-r15-controller-studio-host-baseline.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts','scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
