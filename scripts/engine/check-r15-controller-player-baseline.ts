import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {validatePlayerPresentation} from '../../studio/presentation/player-preflight.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-baseline/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-baseline.ts'],bundle:true,platform:'node',format:'esm',packages:'external',
  write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-player-baseline','BASELINE',[
  {id:'fresh-valid-full-source7-normal-package-and-preflight-are-explicitly-unavailable',async run(){
    const f=createControllerProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'));
    try{assert.equal((await host.advance([[]])).failure,null);}finally{await host.close();}
    assert.throws(()=>validatePlayerPresentation(f.definition),(e:any)=>e.code==='NATIVE_CONTROLLER_PLAYER_UNAVAILABLE');
    assert.throws(()=>prepareNativePlayerPackage(f.root,{id:'fixture:r15-controller-player',name:'Controller Player',version:'1'},f.manifest.scene,'0.4.0-preview.1'),
      (e:any)=>e.code==='NATIVE_CONTROLLER_PLAYER_UNAVAILABLE');
    // Proposed exact compiled13 is a test input, never a delivered package or bypass of build admission.
    const input={schemaVersion:'3.0.0',sdkVersion:'game-sdk/2',kind:'ai-game-studio/player-package',
      project:{id:'fixture:r15-controller-player',name:'Controller Player',version:'1'},scene:f.definition.scene,
      runtime:{tickRate:60,memoryBytes:256*1024*1024,stackBytes:1024*1024,native:{version:'native-player/13',
        program:f.definition.command,resources:f.definition.resources,rendering:f.definition.rendering,
        controller:{version:'native-controller-player/1',catalog:f.definition.controllerResources}}},inputActions:[],audioBuses:[]};
    const pkg=join(f.root,'proposed-player13.json'),observation=join(out,'observation.json'),request=join(out,'request.json');
    writeFileSync(pkg,JSON.stringify(input));writeFileSync(request,JSON.stringify({ticks:1}));files.push(pkg,request);
    const child=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',pkg,'--observe-runtime',observation,'--request',request],
      {encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
    const raw=join(out,'process.json');writeFileSync(raw,JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(raw);
    assert(!child.error);assert.notEqual(child.status,0);assert.match(child.stdout+child.stderr,/NATIVE_PLAYER_PROGRAM_INVALID[\s\S]*unknown field[\s\S]*controller/u);
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{raw,compiler:'NATIVE_CONTROLLER_PLAYER_UNAVAILABLE',preflight:'NATIVE_CONTROLLER_PLAYER_UNAVAILABLE',
      independentPlayer:'PROPOSED13_CONTROLLER_METADATA_REJECTED',actualHeadlessRuntimeTick:1,staticMeshes:512,actors:32,parts:128,
      scope:'Fully authored and admitted full controller source7; proposed13 standalone process is an explicit rejected test input, no window/build delivery claim.'};
  }}
],['scripts/engine/check-r15-controller-player-baseline.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json'],()=>files);
