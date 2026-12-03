import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {Ajv2020} from 'ajv/dist/2020.js';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeProjectSession as HostSession} from '../../studio/runtime-host/native-project-session.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {copyNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {NativeRenderEncoder,NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {createControllerAlternateSceneFixture} from './controller-alternate-scene-fixture.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-host',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-host/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
const validate=new Ajv2020({strict:false,allErrors:true}).compile(JSON.parse(readFileSync('schemas/runtime-projection.schema.json','utf8')));
let fixture:ReturnType<typeof createControllerProjectFixture>,last:RuntimeRenderSnapshot;
await runEngineGate('R15','r15-render-animation/1','controller-studio-host','ACTUAL_STUDIO_POSE_TRANSPORT_PARTIAL_VIEWPORT_AND_PLAYER_NOT_ACCEPTED',[
  {id:'fresh512static32actors-four-parts-direct-and-worker600tick-committed-render-packets-complete-restore',async run(){
    fixture=createControllerProjectFixture(out);const rows=[];
    try{for(const kind of ['direct','worker']){
      const saveRoot=join(out,'saves-'+kind),store=new PlayerSaveStore(saveRoot,'r15-controller');
      const host=kind==='direct'?await NativeProjectSession.open(fixture.root,runtime,{render:true})
        :await NativeSessionHost.open(fixture.root,runtime,{render:true,persistence:{root:saveRoot,gameId:'r15-controller'}});
      const samples:RuntimeRenderSnapshot[]=[];let poses=0;
      try{
        const inspect=(tick:number)=>{
          const frame=host.renderSnapshot(2,tick)!;assert(frame);assert.equal(frame.tick,tick);
          const c=frame.payload.controller!;assert(c);assert.equal(c.observation.tick,tick);assert.equal(c.observation.session,frame.sessionId);
          assert.equal(c.observation.actors.length,32);assert.equal(frame.payload.drawables.filter(d=>d.animation).length,128);
          for(const actor of c.observation.actors){assert.equal(actor.committedTick,tick);assert.equal(Object.keys(actor.boneWorlds).length,16);
            assert.equal(actor.deformation!.morphHash,fixture.definition.controllerResources!.morphHash);}
          poses+=c.observation.actors.length;
          if([0,121,135,241,301,331,421,480,600].includes(tick)){
            assert(validate(frame),JSON.stringify(validate.errors));copyNativeControllerRender(c);samples.push(structuredClone(frame));
          }
          last=frame;return frame;
        };
        inspect(0);
        for(let tick=0;tick<600;tick++){
          if(tick===480){
            const before=structuredClone(inspect(480));
            const saved=kind==='direct'?await (host as NativeProjectSession).savePersistent(store,'complete'):await (host as NativeSessionHost).savePersistent('complete');
            assert.equal(saved.status,'saved');await host.advance([[],[]]);inspect(482);
            const loaded=kind==='direct'?await (host as NativeProjectSession).loadPersistent(store,'complete'):await (host as NativeSessionHost).loadPersistent('complete');
            assert.equal(loaded.status,'loaded');const after=inspect(480);assert.notEqual(after.sessionId,before.sessionId);
            assert.deepEqual(after.payload.controller!.observation.actors,before.payload.controller!.observation.actors);
          }
          const receipt=await host.advance([[]]);assert.equal(receipt.failure,null);inspect(tick+1);
        }
        const raw=join(out,kind+'-frames.json');writeFileSync(raw,JSON.stringify({samples},null,2));files.push(raw);
        rows.push({host:kind,authoritativeTicks:600,rollbackExtraTicks:2,ownedActorPackets:poses,sampledFrames:samples.length,restoreTick:480,raw});
      }finally{await host.close();assert.equal(host.renderSnapshot(2,0),undefined);}
    }}finally{await NativeSessionHost.shutdownIdleWorkers();
      if(fixture)files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));}
    return{rows,normalViewport:'EXPLICIT_UNAVAILABLE',player:'EXPLICIT_UNAVAILABLE',scope:'Actual normal hosts and worker packet only; no GPU/cadence/frame-budget acceptance.'};
  }},
  {id:'actual-process-one-pose-observation-per-presented-batch-headless-zero-and-uninstalled-port-rejection',async run(){
    assert(fixture);const rows=[];
    for(const render of [false,true]){
      const client=new NativeRuntimeClient({projectRoot:fixture.root,executable:runtime}),request=client.request.bind(client);let calls=0;
      client.request=async(...args:Parameters<typeof client.request>)=>{if((args[0] as any).op==='observe_animation_poses')calls++;return request(...args) as any;};
      const host=await NativeProjectSession.open(fixture.root,runtime,{render,client});
      try{assert.equal(calls,render?1:0);await host.advance(Array.from({length:6},()=>[]));assert.equal(calls,render?2:0);
        await host.advance([[]]);assert.equal(calls,render?3:0);rows.push({render,committedTicks:7,poseObservationCalls:calls});}
      finally{await host.close();}
    }
    const {controllerRender:_,...uninstalled}=sessionProjectionFactories;
    await assert.rejects(()=>HostSession.open(fixture.root,runtime,{render:true},uninstalled),(e:any)=>e.code==='NATIVE_CONTROLLER_RENDER_UNAVAILABLE');
    return{rows,headlessZero:true,recursiveQueue:'NOT_USED',uninstalledPort:'REJECTED'};
  }},
  {id:'strict-schema-pose-resource-version-and-late-actor-pins-negative-packets-never-publish',run(){
    assert(last);const c=last.payload.controller!;let negatives=0;
    for(let mode=0;mode<15;mode++){
      const bad=structuredClone(c) as any,p=bad.observation.actors[31];
      if(mode===0)bad.version='future';if(mode===1)bad.extra=1;if(mode===2)bad.catalog.parts[3].sourceHash='bad';
      if(mode===3)bad.catalog.parts[3].resource=bad.catalog.parts[0].resource;if(mode===4)bad.catalog.parts[3].firstCorner=0;
      if(mode===5)bad.catalog.basePath='../outside.json';if(mode===6)p.committedTick--;if(mode===7)p.instance=bad.observation.actors[0].instance;
      if(mode===8)p.sourceHash='a'.repeat(64);if(mode===9)p.deformation.morphHash='a'.repeat(64);if(mode===10)p.deformation.morphWeights['morph:lift']=2;
      if(mode===11)delete p.boneWorlds[Object.keys(p.boneWorlds)[0]];if(mode===12)p.socketWorld[3]=1;
      if(mode===13)bad.observation.actors.push(p);if(mode===14)p.poses[Object.keys(p.poses)[0]].rotation=[0,0,0,0];
      assert.throws(()=>copyNativeControllerRender(bad));negatives++;
    }
    const bad=structuredClone(last);(bad.payload.controller as any).unknown=true;assert.equal(validate(bad),false);
    const owned=copyNativeControllerRender(c),before=owned.observation.actors[0]!.socketWorld[12];
    const caller=structuredClone(c),copy=copyNativeControllerRender(caller);caller.observation.actors[0]!.socketWorld[12]=999;
    assert.equal(copy.observation.actors[0]!.socketWorld[12],before);
    return{negativePackets:negatives,schemaRejectsUnknown:true,ownedResponse:true};
  }},
  {id:'worker-delta-preserves-static-identities-controller-packet-removal-and-malformed-packet-atomicity',run(){
    const encoder=new NativeRenderEncoder(),decoder=new NativeRenderDecoder();decoder.apply(encoder.encode(last.payload));
    const old=decoder.payload!,packet=copyNativeControllerRender(old.controller!);
    const changed={...last.payload,controller:{...packet,observation:{...packet.observation,tick:601,
      actors:packet.observation.actors.map(a=>({...a,committedTick:601}))}}};
    decoder.apply(encoder.encode(changed));assert.equal(decoder.payload!.drawables,old.drawables);
    assert.equal(decoder.payload!.controller!.observation.tick,601);
    const stable=decoder.payload!,bad=encoder.encode({...changed,controller:{...changed.controller,version:'future' as any}})!;
    assert.throws(()=>decoder.apply(bad));assert.equal(decoder.payload,stable);
    const {controller:_,...basic}=last.payload;const removal=encoder.encode(basic);
    assert.throws(()=>decoder.apply(removal));assert.equal(decoder.payload,stable);
    decoder.apply(removal,{session:'session:new-scene',revision:packet.observation.revision,tick:0});assert.equal(decoder.payload!.controller,undefined);
    decoder.apply(null);assert.equal(decoder.payload,undefined);
    return{staticEntriesReused:true,malformedWholePacketRejected:true,controllerRemoval:true,closeCleared:true};
  }},
  {id:'malformed-late-actor-after-actual-committed-tick-fails-session-and-suppresses-current-and-old-frame',async run(){
    const client=new NativeRuntimeClient({projectRoot:fixture.root,executable:runtime}),request=client.request.bind(client);let corrupt=false;
    client.request=async(...args:Parameters<typeof client.request>)=>{
      const response=await request(...args);
      if(corrupt&&(args[0] as any).op==='observe_animation_poses'){
        const changed=structuredClone(response) as any;changed.actors[31].committedTick--;return changed;
      }return response as any;
    };
    const host=await NativeProjectSession.open(fixture.root,runtime,{render:true,client});
    try{assert(host.renderSnapshot(1,0));corrupt=true;
      await assert.rejects(()=>host.advance([[]]),(e:any)=>e.code==='NATIVE_ANIMATION_POSE_INVALID');
      assert.equal(host.renderSnapshot(1,1),undefined);await assert.rejects(()=>host.advance([[]]),(e:any)=>e.code==='NATIVE_LIFECYCLE_FAILED');
      return{actualAuthoritativeTickAdvanced:1,malformedActor:31,frameSuppression:true,continuation:'REJECTED',worldRollback:'NOT_CLAIMED'};
    }finally{await host.close();}
  }},
  {id:'explicit-alternate-controller-scene-direct-and-worker-start-preserves-selected-resource-identity',async run(){
    const f=createControllerAlternateSceneFixture(out),rows=[];
    try{for(const kind of ['direct','worker']){
      const host=kind==='direct'?await NativeProjectSession.open(f.root,runtime,{render:true,manifestPath:'scripts/controller-runtime.json',sceneId:'fixture:controller'})
        :await NativeSessionHost.open(f.root,runtime,{render:true,sceneId:'fixture:controller'});
      try{assert.equal(host.renderSnapshot(1,0)!.payload.activeSceneId,'scene:r15-controller-alternate');
        assert.equal((await host.advance([[],[],[]])).failure,null);const frame=host.renderSnapshot(1,3)!;
        assert.equal(frame.payload.controller!.observation.actors.length,32);assert.equal(frame.tick,3);rows.push({host:kind,ticks:3,selectedScene:frame.payload.activeSceneId});
      }finally{await host.close();}
    }}finally{await NativeSessionHost.shutdownIdleWorkers();}
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    return{rows,basicDefault:'NOT_USED_FOR_CONTROLLER',sceneReplacement:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-studio-host.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/controller-alternate-scene-fixture.ts',
  'scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts','scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json','docs/design/R15-CONTROLLER-RENDER-WIRE-CONTRACT.json','schemas/runtime-projection.schema.json',
  runtime,...nativeRuntimeEvidenceSources()],()=>files);
