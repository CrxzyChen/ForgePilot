import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createPointLightProject} from './point-light-project-fixture.ts';
import {NATIVE_BURST3D_DESCRIPTOR} from '../../studio/contracts/native-burst3d.ts';
import {parseBurst3D} from '../../studio/resource-validation/native-burst3d.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
const out=mkdtempSync(resolve('artifacts/burst3d-detached-'));
const {root,scene,manifest,put}=createPointLightProject(out);
scene.objects=scene.objects.filter(o=>['fixture:root','fixture:mesh','fixture:camera'].includes(o.id));
const mesh=scene.objects.find(o=>o.id==='fixture:mesh')!;
mesh.parentId='fixture:root';mesh.components=mesh.components.filter(c=>c.type!=='render:material');
mesh.components[0]!.data.position={x:1,y:0,z:0};
const b=Object.fromEntries(NATIVE_BURST3D_DESCRIPTOR.fields.map(f=>[f.name,structuredClone(f.default)]));
Object.assign(b,{detachOnTrigger:true,maxBursts:3,durationTicks:16,velocity:{x:1,y:0,z:0}});
mesh.components.push({id:'instance:burst',type:'render:burst3d',enabled:true,data:b});
manifest.builtin_components.push('render:burst3d');
manifest.systems[0].writable=scene.objects.flatMap(o=>o.components.map(c=>({object:o.id,component:c.id})));
put(manifest.scene,scene);put('scripts/runtime.json',manifest);
put('scripts/light.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(c){
const t=c.tick+1;c.writeField('fixture:root','instance:transform3d','/rotation/y',t*3);
c.writeField('fixture:root','instance:transform3d','/position/x',t*.1);
if([2,8,14,15,24].includes(t))c.writeField('fixture:mesh','instance:burst','/startTick',t);
if(t===18||t===19)c.writeObjectState!('fixture:mesh',{...c.readObject!('fixture:mesh').local,visible:t===19});
if(t===22)c.writeField('fixture:mesh','instance:burst','/startTick',-1);
if(t===25)c.setComponentEnabled('fixture:mesh','instance:burst',false);
if(t===26)c.setComponentEnabled('fixture:mesh','instance:burst',true);
if(t===28)c.destroy('fixture:mesh');
}});`);
const save=(name:string,data:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(data,null,2));return path;};
save('fixture',{root});
for(const change of [{version:'native-burst3d/3'},{maxBursts:1.5},{maxBursts:17},{count:6},{worldSpace:true},{detachOnTrigger:false}])assert.throws(()=>parseBurst3D({...b,...change}));
const pkg=save('package',prepareNativePlayerPackage(root,{id:'fixture:detached',name:'Detached neutral',version:'1'},manifest.scene,'0.4.0-preview.1').payload);
const session=await NativeProjectSession.open(root,resolve('target/debug/game-runtime.exe'),{render:true});
const cases=[];let first:unknown;
try {
 for(let tick=1;tick<=30;tick++) {
  const step=await session.advance([[]]);assert.equal(step.failure,null);
  if(![2,5,8,14,15,18,19,20,22,24,25,26,28,30].includes(tick))continue;
  const snapshot=session.renderSnapshot(1,tick)!;assert(snapshot);
  const d=snapshot.payload.drawables.find(d=>d.objectId==='fixture:mesh'),emissions=d?.burstEmissions??[];
  const starts=emissions.map(e=>e.burst.startTick);
  if(tick===2){assert.deepEqual(starts,[2]);first=emissions[0]!.worldMatrix;}
  if(tick===5){assert.deepEqual(starts,[2]);assert.deepEqual(emissions[0]!.worldMatrix,first);assert.notDeepEqual(d!.worldMatrix,first);}
  if(tick===8)assert.deepEqual(starts,[2,8]);
  if(tick===14)assert.deepEqual(starts,[2,8,14]);
  if(tick===15)assert.deepEqual(starts,[8,14,15]);
  if(tick===24)assert.deepEqual(starts,[24]);
  if([18,19,20,22,25,26,28,30].includes(tick))assert.deepEqual(starts,[]);
  if(tick>=28)assert.equal(d,undefined);
  save('studio-'+tick,snapshot);
  const request=save('request-'+tick,{ticks:tick,inputs:[]}),observation=join(out,'player-'+tick+'.json');
  const run=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',pkg,'--observe-runtime',observation,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
  assert.equal(run.status,0,run.stderr);const observed=JSON.parse(readFileSync(observation,'utf8'));assert.equal(observed.status,'completed');
  assert.deepEqual(observed.renderSnapshot.payload,snapshot.payload);
  cases.push({tick,starts,parity:true});
 }
}finally{await session.close();assert.equal(session.transportResidency.childProcesses,0);}
save('result',{status:'passed',cases,negativeCases:6,scope:'Ordinary source session and native Player replay; transformed parent, overlap, capacity recycling, cancellation, disable/re-enable, deletion. No GPU claim.'});
console.log(out);
