import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { copyNativeAnimationPoseRequests, validateNativeAnimationPoseObservation } from '../../studio/resource-validation/native-animation-pose.ts';
import type { NativeAnimationPoseObservation, NativeAnimationPoseRequest } from '../../studio/contracts/native-animation-pose.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
import type { NativeObservationIdentity } from '../../studio/resource-validation/native-component-observation.ts';

mkdirSync('artifacts/engine-functional/r15-pose-observation', {recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-pose-observation/run-'));
const runtime=resolve('target/debug/game-runtime.exe'),files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
let fixture: Record<string, any>;
let sample: NativeAnimationPoseObservation;
let sampleRequests: NativeAnimationPoseRequest[];
await runEngineGate('R15','r15-render-animation/1','pose-observation','INTERNAL_HOST_POSE_OBSERVATION_PARTIAL_NOT_ACCEPTED',[
  {id:'actual-native-session-identity-tick-retry-and-closed-lifecycle',run(){
    const path=join(output,'program.json');
    const args=['test','--locked','-p','ai-game-runtime','--lib','animation_pose_observation_identity','--','--nocapture'];
    const child=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:8*1024*1024,
      env:{...process.env,R15_POSE_TRANSPORT_FIXTURE:path}});
    const log=raw('rust',{command:['cargo',...args],fixtureOutput:path,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});
    assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
    assert.match(child.stdout,/^test native_program::animation_pose_port_tests::animation_pose_observation_identity_tick_retry_detached_output_and_close_are_exact \.\.\. ok$/mu);
    assert(child.stdout.includes('1 passed; 0 failed; 0 ignored;'));
    fixture=JSON.parse(readFileSync(path,'utf8'));files.push(path);
    return {log,actualCases:1,ignores:0,scope:'NativeSession actual pose source; generated process fixture is not an extra passing case.'};
  }},
  {id:'real-jsonlines-client-six-hundred-tick-pose-read-complete-save-new-identity-and-retry',async run(){
    assert(fixture);
    const client=new NativeRuntimeClient({executable:runtime,projectRoot:resolve('.'),timeoutMs:30000});
    const rows:unknown[]=[];
    try {
      let identity=await client.request<NativeObservationIdentity>(fixture);
      const hash=fixture.components.find(([,c]:any)=>c.component_type==='animation:root-state')[1].value.sourceHash;
      const actors=copyNativeAnimationPoseRequests([0,1].map(i=>({instance:'animation-instance:actor-'+String(i).padStart(2,'0'),sourceHash:hash,
        actorWorld:[2,0,0,0,0,3,0,0,0,0,4,0,10,20,30,1]})));
      let sequence=0;
      const observe=async()=>validateNativeAnimationPoseObservation(await client.request({op:'observe_animation_poses',request:{
        version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:identity.tick,actors,
      }}),actors,identity);
      for(let tick=0;tick<600;tick++){
        if([0,126,250,300,331,421,480].includes(tick)){
          const before=await client.request({op:'checkpoint_physics',session:identity.session,revision:identity.revision});
          const pose=await observe();assert.equal(pose.actors[0]!.poses['bone:joint15']!.translation[1],0);
          const layer=pose.actors[1]!.poses['bone:joint15']!.translation[1];
          assert(Math.abs(pose.actors[1]!.socketWorld[13]-(20+3*(layer+.25)))<1e-10);
          const wanted=tick===250?10/60:tick===300?0:tick===331?1/60:tick===421?.5/60:undefined;
          if(wanted!==undefined)assert(Math.abs(layer-wanted)<1e-10,`${tick}: ${layer} != ${wanted}`);
          assert.deepEqual(await observe(),pose);
          assert.deepEqual(await client.request({op:'checkpoint_physics',session:identity.session,revision:identity.revision}),before);
          rows.push({tick,pose});sample=pose;sampleRequests=actors;
          if(tick===480){
            const old={...identity};identity=await client.request({op:'restore_physics',program:fixture,checkpoint:before,expected_session:identity.session,expected_revision:identity.revision});
            assert.notEqual(identity.session,old.session);assert.equal(identity.tick,480);sequence=0;
            const restored=await observe();assert.deepEqual(restored.actors,pose.actors);
            await assert.rejects(()=>client.request({op:'observe_animation_poses',request:{version:pose.version,session:old.session,revision:old.revision,expected_tick:old.tick,actors}}),
              (e:any)=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
          }
        }
        const request={op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence:sequence++,expected_tick:identity.tick,ticks:1,inputs:[[]]}};
        const receipt=await client.request<any>(request);assert.equal(receipt.failure,null);identity.tick=receipt.next_tick;
        if(tick===250){await observe();assert.deepEqual(await client.request(request),receipt);}
      }
      await assert.rejects(()=>client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:599,actors}}),(e:any)=>e.code==='SDK_OBSERVATION_TICK');
      const invalid=structuredClone(actors);invalid[1]!.sourceHash='f'.repeat(64);
      await assert.rejects(()=>client.request({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:identity.session,revision:identity.revision,expected_tick:600,actors:invalid}}),(e:any)=>e.code==='SDK_ANIMATION_POSE_INVALID');
      assert.equal((await observe()).tick,600);
      await client.request({op:'close',session:identity.session,revision:identity.revision});
      await assert.rejects(()=>observe(),(e:any)=>e.code==='SDK_SESSION_CLOSED');
      return {raw:raw('process-journey',{rows,actors:2,ticks:600,saveTick:480}),scope:'Actual internal source JSON-lines transport; not selected compiler or two-host rendering.'};
    }finally{await client.dispose();}
  }},
  {id:'strict-owned-ts-request-and-late-response-negatives-fail-before-exposure',run(){
    assert(sample&&sampleRequests);
    const identity={session:sample.session,revision:sample.revision,tick:sample.tick};
    for(let mode=0;mode<10;mode++){
      const bad=structuredClone(sample);
      switch(mode){case 0:bad.actors[1]!.sourceHash='f'.repeat(64);break;case 1:bad.actors[1]!.committedTick++;break;
        case 2:bad.actors[1]!.instance=bad.actors[0]!.instance;break;case 3:bad.actors[1]!.socketWorld[3]=1;break;
        case 4:delete bad.actors[1]!.boneWorlds['bone:joint15'];break;case 5:bad.actors[1]!.poses['bone:joint15']!.rotation=[0,0,0,0];break;
        case 6:bad.actors[1]!.poses['bone:joint15']!.translation[0]=NaN;break;case 7:(bad.actors[1] as any).rootDelta=[1,0,0];break;
        case 8:bad.actors[1]!.nodeWorlds['bone:foreign']=[...bad.actors[1]!.socketWorld];break;default:bad.tick++;
      }assert.throws(()=>validateNativeAnimationPoseObservation(bad,sampleRequests,identity));
    }
    for(const bad of [[sampleRequests[0],sampleRequests[0]],new Array(1),Array(33).fill(sampleRequests[0]),[{...sampleRequests[0],actorWorld:new Array(16)}],
      [{...sampleRequests[0],actorWorld:Array(16).fill(0)}]])assert.throws(()=>copyNativeAnimationPoseRequests(bad));
    const copied=validateNativeAnimationPoseObservation(sample,sampleRequests,identity);copied.actors[1]!.socketWorld[13]=999;
    assert.notEqual(copied.actors[1]!.socketWorld[13],sample.actors[1]!.socketWorld[13]);
    const tiny=structuredClone(sampleRequests);tiny[0]!.actorWorld=[1e-6,0,0,0,0,1,0,0,0,0,1e6,0,0,0,0,1];
    assert.equal(copyNativeAnimationPoseRequests(tiny).length,2);
    return {responseNegatives:10,requestNegatives:5,ownership:'Copied whole response',scope:'Pure TS validation; no fabricated host pixels.'};
  }},
  {id:'direct-and-worker-host-queues-dispatch-and-keep-unavailable-source-explicit',async run(){
    const f=createPointLightProject(output,'pose-observation-limited');files.push(...f.files);
    for(const kind of ['direct','worker']){
      const host=kind==='direct'?await NativeProjectSession.open(f.root,runtime):await NativeSessionHost.open(f.root,runtime);
      try{
        const observed=await host.observeNative([]);
        const identity={session:observed.session,revision:observed.revision,tick:observed.tick};
        await assert.rejects(()=>host.observeAnimationPosesNative([],identity),(e:any)=>e.code==='SDK_ANIMATION_POSE_UNAVAILABLE');
        assert.equal((await host.advance([[]])).failure,null);
        await assert.rejects(()=>host.observeAnimationPosesNative([],identity),(e:any)=>e.code==='NATIVE_OBSERVATION_CONFLICT');
        await assert.rejects(()=>host.observeAnimationPosesNative([]),(e:any)=>e.code==='SDK_ANIMATION_POSE_UNAVAILABLE');
        assert.equal((await host.advance([[]])).failure,null);
      }finally{await host.close();}
    }
    await NativeSessionHost.shutdownIdleWorkers();
    return {hosts:['direct','worker'],result:'UNAVAILABLE_SOURCE_REJECTION_AND_QUEUE_CONTINUATION_TESTED',
      compiler:'FULL_CONTROLLER3_STILL_UNAVAILABLE',studio:'RENDER_CONSUMER_NOT_INSTALLED',player:'RENDER_CONSUMER_NOT_INSTALLED',parentP82_02:'NOT_RUN'};
  }},
],['scripts/engine/check-r15-pose-observation.ts','scripts/engine/point-light-project-fixture.ts','scripts/engine/evidence.ts',
  'docs/design/R15-POSE-OBSERVATION-CONTRACT.json','docs/design/R15-COMMITTED-POSE-PORT-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
