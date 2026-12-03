import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {validateNativeAnimationPoseObservation} from '../../studio/resource-validation/native-animation-pose.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage as installedPlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {compileNativePlayerPackage} from '../../studio/compiler/native-player-package.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeProjectSession as RuntimeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {nativeAnimationDeliveryClosure} from '../../studio/compiler/native-animation-delivery.ts';
import {nativeAnimationSelection} from '../../studio/compiler/native-animation.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-project-admission',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-project-admission/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
let f:ReturnType<typeof createControllerProjectFixture>;
await runEngineGate('R15','r15-render-animation/1','controller-project-admission','FULL_COMPILER_AND_HEADLESS_RUNTIME_PARTIAL_NOT_ACCEPTED',[
  {id:'fresh512static32actors-four-parts-strict-compiler-source7-and-actual-runtime-open',async run(){
    f=createControllerProjectFixture(out);assert.equal(f.definition.command.animation!.version,'native-animation-clocks/7');assert.equal(f.definition.command.animation!.skins!.length,128);
    assert.equal(f.definition.controllerResources!.parts.length,4);
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:f.root});
    try{const identity=await client.request<any>(f.definition.command);assert.equal(identity.tick,0);
      const actors=f.document.runtimeSource.bindings.map(b=>({instance:b.id,sourceHash:f.definition.controllerResources!.poseSourceHash,
        actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as any}));
      const observe=async()=>validateNativeAnimationPoseObservation(await client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',
        session:identity.session,revision:identity.revision,expected_tick:identity.tick,actors}}),actors,identity);
      const poses=await observe();
      assert.equal(poses.actors.length,32);for(const pose of poses.actors){assert.equal(Object.keys(pose.boneWorlds).length,16);
        assert.equal(pose.deformation!.morphBaseHash,f.definition.controllerResources!.baseHash);assert.equal(pose.deformation!.morphHash,f.definition.controllerResources!.morphHash);}
      let sequence=0,restored=false;const samples:any[]=[{tick:0,actors:poses.actors}];
      for(let tick=0;tick<600;tick++){
        if(tick===480){const saved=await client.request({op:'checkpoint_physics',session:identity.session,revision:identity.revision});
          const before=await observe(),old=identity.session,next=await client.request<any>({op:'restore_physics',program:f.definition.command,checkpoint:saved,
            expected_session:identity.session,expected_revision:identity.revision});
          assert.notEqual(next.session,old);assert.equal(next.tick,480);Object.assign(identity,next);sequence=0;
          assert.deepEqual((await observe()).actors,before.actors);restored=true;}
        const receipt=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,
          sequence:sequence++,expected_tick:identity.tick,ticks:1,inputs:[[]]}});
        assert.equal(receipt.failure,null,JSON.stringify(receipt.failure));identity.tick=receipt.next_tick;
        if([120,134,240,299,300,330,420,480,599].includes(tick)){
          const p=await observe();assert.equal(p.actors.length,32);
          for(const [i,actor] of p.actors.entries()){assert.equal(actor.committedTick,tick+1);assert.equal(actor.deformation!.morphHash,f.definition.controllerResources!.morphHash);
            assert(Math.abs(actor.deformation!.morphWeights['morph:lift']!-Math.sin(tick/30+i)*.75)<1e-10);}
          samples.push({tick:tick+1,actors:p.actors});
        }
      }
      assert(restored);const raw=join(out,'journey.json');writeFileSync(raw,JSON.stringify({identity,samples,catalog:f.definition.controllerResources},null,2));files.push(raw);
      return{raw,actualRuntimeActors:32,skins:128,authoritativeTicks:600,actualPoseSamples:samples.length*32,completePhysicsRestoreTick:480,hostFrames:'NOT_RUN'};
    }finally{await client.dispose();files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));}
  }},
  {id:'engine-schema-overrides-missing-disabled-stale-state-and-foreign-body-negatives-reject',run(){
    assert(f);const originalScene=structuredClone(f.scene),registry={schemaVersion:'2.0.0-alpha.1',components:[] as any[]};let negatives=0;
    for(const type of ['animation:controller','animation:event-cursor','animation:root-state','animation:action-state','animation:parameters','animation:deformation-parameters']){
      f.put('capabilities/components.json',{...registry,components:[{type,label:'Fake',fields:[]}]});assert.throws(()=>prepareNativeProjectDefinition(f.root),(e:any)=>e.code==='NATIVE_CONTROLLER_COMPONENT_INVALID');negatives++;}
    f.put('capabilities/components.json',registry);
    const actor=originalScene.objects.find(o=>o.id==='actor:31')!;
    for(let mode=0;mode<6;mode++){
      const scene=structuredClone(originalScene),a=scene.objects.find(o=>o.id===actor.id)!,state=a.components.find(c=>c.type==='animation:root-state')!;
      if(mode===0)state.enabled=false;if(mode===1)state.data.sourceHash='a'.repeat(64);if(mode===2)state.data.instanceId='animation-instance:foreign';
      if(mode===3)a.components.splice(a.components.indexOf(state),1);if(mode===4)a.components.find(c=>c.type==='physics:rigidbody3d')!.data.bodyType='static';
      if(mode===5)a.components.find(c=>c.type==='animation:deformation-parameters')!.data.morphB=2;
      f.put(f.manifest.scene,scene);assert.throws(()=>prepareNativeProjectDefinition(f.root),(e:any)=>e.code==='NATIVE_CONTROLLER_COMPONENT_INVALID');negatives++;
    }
    f.put(f.manifest.scene,originalScene);return{negativeCases:negatives,originalSceneRestored:true};
  }},
  {id:'uninstalled-window-and-player-hosts-reject-instead-of-basic-animation-fallback',async run(){
    // Normal delivery is installed. Retain the original unavailable assertion
    // against the compiler's actual preflight port with an explicitly absent backend.
    const normal=installedPlayerPackage(f.root,{id:'project:r15-controller',name:'Controller',version:'1'},f.manifest.scene,'0.4.0-preview.1');
    assert.equal(normal.payload.runtime.native.version,'native-player/13');
    let uninstalledCalls=0;
    const prepareNativePlayerPackage=(...args:Parameters<typeof installedPlayerPackage>)=>compileNativePlayerPackage(...args,definition=>{
      uninstalledCalls++;assert.equal(definition.command.animation?.version,'native-animation-clocks/7');
      throw new ProjectError('NATIVE_CONTROLLER_PLAYER_UNAVAILABLE','Diagnostic composition has no controller Player presentation backend.');
    });
    assert(f);assert.throws(()=>prepareNativePlayerPackage(f.root,{id:'project:r15-controller',name:'Controller',version:'1'},f.manifest.scene,'0.4.0-preview.1'),
      (e:any)=>e.code==='NATIVE_CONTROLLER_PLAYER_UNAVAILABLE');
    assert.equal(uninstalledCalls,1);
    // Preserve the original unavailable-host assertion for a genuinely uninstalled composition.
    const {controllerRender:_,...uninstalled}=sessionProjectionFactories;
    await assert.rejects(()=>RuntimeProjectSession.open(f.root,runtime,{render:true},uninstalled),(e:any)=>e.code==='NATIVE_CONTROLLER_RENDER_UNAVAILABLE');
    return{compiler:'INSTALLED_SOURCE7_RESOURCE_CLOSURE',runtime:'ACTUAL600TICK_JOURNEY',uninstalledStudioPort:'EXPLICIT_UNAVAILABLE',
      normalStudio:'QUALIFIED_BY_SEPARATE_CONTROLLER_HOST_AND_VIEWPORT_GATES',player:'NORMAL_COMPILER_INSTALLED13_UNINSTALLED_PREFLIGHT_REJECTS',uninstalledCalls,parentP82_02:'NOT_RUN'};
  }},
  {id:'cold-export-closure-includes-controller-base-animation-and-real-mesh-files-and-rejects-drift',run(){
    assert(f);const definition=prepareNativeProjectDefinition(f.root),closure=nativeAnimationDeliveryClosure(f.root,[definition]);
    assert.equal(closure.files.length,7);assert.equal(closure.bindings.length,128);
    assert(closure.files.some(p=>p.path==='animations/controllers.json'));assert(closure.files.some(p=>p.path==='animations/controller-base.json'));
    let rejected=0;for(const file of closure.files){
      const path=join(f.root,file.path),bytes=readFileSync(path);try{writeFileSync(path,Buffer.concat([bytes,Buffer.from(' ')]));
        assert.throws(()=>nativeAnimationDeliveryClosure(f.root,[definition]),(e:any)=>e.code==='BUILD_ANIMATION_STALE');rejected++;}
      finally{writeFileSync(path,bytes);}
    }
    return{files:closure.files,resourceDriftRejections:rejected,playerDelivery:'QUALIFIED_BY_SEPARATE_NORMAL_DELIVERY_GATE',scope:'Verified cold file closure only; no exported Player acceptance.'};
  }},
  {id:'strict-full-selection-and-actual-runtime-resource-graph-state-negatives-reject-before-ticks',async run(){
    assert(f);const selection=f.manifest.animation;
    assert.equal(nativeAnimationSelection(selection,'game-project/9')!.controllers,'animations/controllers.json');
    for(let mode=0;mode<6;mode++){
      const bad=structuredClone(selection) as any;
      if(mode===0)delete bad.controllerHash;if(mode===1)bad.controllerHash='invalid';if(mode===2)bad.extra=true;
      if(mode===3)bad.controllers='../outside.json';if(mode===4)delete bad.skins;if(mode===5)bad.source='animations/./clocks.json';
      assert.throws(()=>nativeAnimationSelection(bad,'game-project/9'),(e:any)=>e.code==='NATIVE_ANIMATION_INVALID');
    }
    assert.throws(()=>nativeAnimationSelection(selection,'game-project/8'),(e:any)=>e.code==='NATIVE_ANIMATION_INVALID');
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:f.root});const rejected:Array<{mode:number;code:string}>=[];
    try{for(let mode=0;mode<5;mode++){
      const command=structuredClone(f.definition.command) as any;
      if(mode===0)command.animation.roots.definition.extra='x'.repeat(256*1024);
      if(mode===1)command.animation.roots.definition.clips[0].tracks[0].keys[0].value=[0,0];
      if(mode===2)command.components.find(([,c]:any)=>c.component_type==='animation:controller')[1].value.version='future';
      if(mode===3)command.components.find(([,c]:any)=>c.component_type==='animation:parameters')[1].value.p_speed=2;
      if(mode===4)command.animation.roots.bindings[0].body='body:missing';
      await assert.rejects(()=>client.request(command),(e:any)=>{rejected.push({mode,code:e.code});return mode<=1||mode===4?e.code==='SDK_ANIMATION_ROOT_INVALID':e.code==='SDK_ANIMATION_CONTROLLER_INVALID';});
    }}finally{await client.dispose();}
    return{selectionNegatives:7,actualRuntimeNegatives:rejected,stepsBeforeRejection:0,ordinarySdkValueLimits:'UNCHANGED'};
  }},
  {id:'fresh-compiled-full-controller-direct-and-worker-host-queues-advance-and-observe-owned-poses',async run(){
    assert(f);const actors=f.document.runtimeSource.bindings.map(b=>({instance:b.id,sourceHash:f.definition.controllerResources!.poseSourceHash,
      actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as any}));
    const results=[];
    try{for(const kind of ['direct','worker']){
      const host=kind==='direct'?await NativeProjectSession.open(f.root,runtime):await NativeSessionHost.open(f.root,runtime);
      try{const initial=await host.observeAnimationPosesNative(actors);assert.equal(initial.tick,0);assert.equal(initial.actors.length,32);
        const result=await host.advance(Array.from({length:7},()=>[]));assert.equal(result.failure,null);
        const poses=await host.observeAnimationPosesNative(actors);assert.equal(poses.tick,7);assert.equal(poses.actors.length,32);
        assert.equal(host.renderSnapshot(1,0),undefined);results.push({host:kind,ticks:7,ownedPoses:poses.actors.length,rendering:'NOT_INSTALLED'});
      }finally{await host.close();}
    }}finally{await NativeSessionHost.shutdownIdleWorkers();}
    return{results,scope:'Actual headless hosts only; no viewport or Player acceptance.'};
  }}
],['scripts/engine/check-r15-controller-project-admission.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'scripts/engine/selected-render-animation-fixture.ts','scripts/engine/render-animation-fixture.ts','scripts/engine/evidence.ts',
  'studio/compiler/native-controller-resources.ts','studio/compiler/native-controller-components.ts','schemas/native-animation-controller-components.json',
  'studio/compiler/native-player-package.ts','studio/workspace/player-build-service.ts','studio/presentation/player-preflight.ts','studio/contracts/project.ts',
  'docs/design/R15-CONTROLLER-PROJECT-ADMISSION-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
