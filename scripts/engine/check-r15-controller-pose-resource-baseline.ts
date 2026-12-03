import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-pose-resource-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-pose-resource-baseline/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
await runEngineGate('R15','r15-render-animation/1','controller-pose-resource-baseline','BASELINE',[
  {id:'fresh-full32track-resource-below256KiB-is-rejected-by-ordinary-sdk-value-charge',async run(){
    const f=createControllerProjectFixture(out),pose=f.document.runtimeSource.roots.definition,bytes=Buffer.byteLength(JSON.stringify(pose));
    assert.equal(pose.bones.length,16);assert.equal(pose.clips.length,3);assert(pose.clips.every((c:any)=>c.tracks.length===32));assert(bytes<256*1024);
    assert(Buffer.byteLength(JSON.stringify(f.document.runtimeSource.deformations.morph))<256*1024);
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:f.root});let rejection:any;
    try{await assert.rejects(()=>client.request(f.definition.command),(e:any)=>{rejection={code:e.code,message:e.message};return e.code==='SDK_VALUE_LIMIT';});}
    finally{await client.dispose();}
    const raw=join(out,'failure.json');writeFileSync(raw,JSON.stringify({rejection,encodedPoseBytes:bytes,encodedPoseLimit:256*1024,actors:32,skinBindings:128,
      scope:'Actual freshly compiled controller3/source7 resource. Ordinary component allowance remains unchanged.'},null,2));files.push(raw);
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{raw,rejection,encodedPoseBytes:bytes,ordinarySdkLimit:'UNCHANGED',parentAcceptance:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-pose-resource-baseline.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts','scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-POSE-RESOURCE-ADMISSION-CONTRACT.json','docs/design/R15-CONTROLLER-POSE-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
