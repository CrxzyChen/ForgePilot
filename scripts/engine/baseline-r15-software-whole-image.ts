import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-software-whole-image-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-software-whole-image-before/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','software-whole-image-before','BASELINE',[
 {id:'full-parent-ten-committed-epochs-frozen-with-independent-software-raster-and-shadow-absent',async run(){
  assert.equal(existsSync('scripts/engine/software-reference-raster.ts'),false);
  const f=createControllerPerformanceProjectFixture(out),snapshots=[];
  assert.equal(f.document.runtimeSource.roots.definition.socket.boneId,'bone:joint15');assert.equal(f.document.attachments.bindings.length,32);
  const session=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true,seed:1501});
  try{for(let tick=1;tick<=600;tick++){assert.equal((await session.advance([[]])).failure,null);
   if([1,121,135,241,300,301,331,421,480,600].includes(tick)){
    const snapshot=session.renderSnapshot(1,tick)!;assert.equal(snapshot.payload.drawables.length,672);
    assert.equal(snapshot.payload.controller!.observation.actors.length,32);snapshots.push(snapshot);
   }}
  }finally{await session.close();}
  const path=join(out,'snapshots.json');writeFileSync(path,JSON.stringify(snapshots));files.push(path);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return {root:f.root,snapshots:path,actualSourceTicks:600,epochs:snapshots.map(s=>s.tick),drawableCandidates:672,softwareRaster:'NOT_IMPLEMENTED',independentShadowMask:'NOT_IMPLEMENTED',bothBackendReferenceComparison:'NOT_RUN'};
 }}
],['scripts/engine/baseline-r15-software-whole-image.ts','docs/design/R15-INDEPENDENT-SOFTWARE-WHOLE-IMAGE-CONTRACT.json','scripts/engine/controller-performance-project-fixture.ts','scripts/engine/controller-gpu-numeric-reference.ts','scripts/engine/check-r15-controller-window-pixels.ts',...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
