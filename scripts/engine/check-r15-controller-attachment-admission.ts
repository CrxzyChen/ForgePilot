import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {runEngineGate} from './evidence.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
const base='artifacts/engine-functional/r15-controller-attachment-admission';mkdirSync(base,{recursive:true});const out=mkdtempSync(resolve(base,'run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe'),runtime=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-attachment-admission.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-attachment-admission','EXPLICIT_DOCUMENT2_SEMANTIC_LINKS_RUNTIME_WRITER_AND_INDEPENDENT_PLAYER_COMPONENT',[
 {id:'source2-strict-semantic-hierarchy-matrix-writer-budget-and-old-selection-negatives',run(){
  const f=createControllerAttachmentProjectFixture(join(out,'source')),doc=structuredClone(f.document),scene=structuredClone(f.scene),manifest=structuredClone(f.manifest);
  const put=(d:any,s:any,m:any)=>{const text=JSON.stringify(d,null,2)+'\n';f.put('animations/controllers.json',text);f.put(m.scene,s);f.put('scripts/runtime.json',{...m,animation:{...m.animation,controllerHash:controllerSha(text)}});};
  const definition=prepareNativeProjectDefinition(f.root);assert.equal(definition.controllerAttachments!.bindings.length,32);assert.equal(definition.command.engine_write_policy!.components.filter(k=>k.object.startsWith('attachment:')).length,64);
  const mutations:Array<[string,(d:any,s:any,m:any)=>void]>=[
   ['unknown-version',d=>d.attachments.version='unknown'],['unknown-field',d=>d.attachments.bindings[31].extra=1],['unknown-instance',d=>d.attachments.bindings[31].instance='animation-instance:missing'],['unknown-socket',d=>d.attachments.bindings[31].socketId='socket:missing'],['unknown-mesh',d=>d.attachments.bindings[31].component='instance:missing'],['duplicate-actor',d=>d.attachments.bindings[31].instance=d.attachments.bindings[0].instance],['duplicate-object',d=>d.attachments.bindings[31].object=d.attachments.bindings[0].object],['thirtythree',d=>d.attachments.bindings.push({...d.attachments.bindings[0],object:'attachment:extra',instance:'animation-instance:extra'})],['empty',d=>d.attachments.bindings=[]],['projective',d=>d.attachments.bindings[31].localMatrix[3]=1],['singular',d=>d.attachments.bindings[31].localMatrix[0]=0],['overflow',d=>d.attachments.bindings[31].localMatrix[0]=1e100],
   ['disabled',(d,s)=>s.objects.find((o:any)=>o.id==='attachment:cube-31').enabled=false],['parent',(d,s)=>s.objects.find((o:any)=>o.id==='attachment:cube-31').parentId='actor:0'],['child',(d,s)=>s.objects.find((o:any)=>o.id==='static:mesh-0').parentId='attachment:cube-31'],['physics',(d,s)=>s.objects.find((o:any)=>o.id==='attachment:cube-31').components.push({id:'instance:body',type:'physics:rigidbody3d',enabled:true,data:{bodyType:'kinematic'}})],
   ['writer',(d,s,m)=>m.systems[0].writable.push({object:'attachment:cube-31',component:'instance:t'})],['namespace',(d,s,m)=>m.systems[0].object_namespace='attachment'],['old-selection-extra',d=>d.version='native-animation-controller/1'],['missing-attachments',d=>delete d.attachments]
  ];let rejected=0;const errors:any[]=[];
  for(const [name,change]of mutations){const d=structuredClone(doc),s=structuredClone(scene),m=structuredClone(manifest);change(d,s,m);put(d,s,m);let error:any;try{prepareNativeProjectDefinition(f.root);}catch(e){error=e;}assert(error?.code,'Unexpected admission of '+name);assert(['NATIVE_CONTROLLER_ATTACHMENT_INVALID','NATIVE_CONTROLLER_RESOURCE_INVALID','NATIVE_PHYSICS_COMPOSITION'].includes(error.code),name+': '+error.code);errors.push({name,code:error.code,message:error.message});rejected++;}
  put(doc,scene,manifest);assert.equal(prepareNativeProjectDefinition(f.root).controllerAttachments!.bindings.length,32);const raw=join(out,'source-negatives.json');writeFileSync(raw,JSON.stringify(errors));files.push(raw);return{raw,rejected,followers:32,engineOwnedKeys:64};
 }},
 {id:'independently-loaded-player-policy-selection-links-and-cold-resource-revision-reject',run(){
  const f=createControllerAttachmentProjectFixture(join(out,'player')),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-attachment-negatives',name:'Attachment negatives',version:'1'},f.manifest.scene,'functional-r15'),original:any=compiled.payload;
  const mutations:Array<[string,(p:any)=>void]>=[['old-selection-extra',p=>p.runtime.native.controller.version='native-controller-player/1'],['null',p=>p.runtime.native.controller.attachments=null],['missing-policy',p=>delete p.runtime.native.program.engine_write_policy],['unowned-transform',p=>p.runtime.native.program.engine_write_policy.components=p.runtime.native.program.engine_write_policy.components.filter((k:any)=>!(k.object==='attachment:cube-31'&&k.component==='instance:t'))],['writer',p=>p.runtime.native.program.systems[0].writable.push({object:'attachment:cube-31',component:'instance:t'})],['namespace',p=>p.runtime.native.program.systems[0].object_namespace='attachment'],['late-foreign-socket',p=>p.runtime.native.controller.attachments.bindings[31].socketId='socket:foreign'],['late-stale-document',p=>p.runtime.native.controller.catalog.controllerHash='f'.repeat(64)]];
  const outcomes:any[]=[];const check=(name:string,p:any,valid:boolean)=>{const path=join(f.root,name+'.player.json');writeFileSync(path,JSON.stringify(p));const c=spawnSync(player,['--package',path,'--verify'],{encoding:'utf8',windowsHide:true,timeout:60000});assert(!c.error);assert.equal(c.status===0,valid,name+': '+c.stdout+c.stderr);outcomes.push({name,exit:c.status,stdout:c.stdout,stderr:c.stderr});};
  check('valid',original,true);for(const[name,change]of mutations){const p=structuredClone(original);change(p);check(name,p,false);}const raw=join(out,'player-negatives.json');writeFileSync(raw,JSON.stringify(outcomes));files.push(raw);return{raw,independentPlayerRejections:mutations.length,ordinaryPackage:'ADMITTED'};
 }},
 {id:'actual-guest-transform-write-is-engine-owned-and-failed-session-remains-terminal',async run(){
  const f=createControllerAttachmentProjectFixture(join(out,'runtime')),source=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');
  f.put('scripts/render-animation.ts',source.replace('if(!ctx.readAnimation||!ctx.controlAnimation)',"if(ctx.tick===0)ctx.writeField('attachment:cube-31' as SemanticId,'instance:t','/position/x',999);if(!ctx.readAnimation||!ctx.controlAnimation)"));
  const definition=prepareNativeProjectDefinition(f.root),client=new NativeRuntimeClient({executable:runtime,projectRoot:f.root});try{
   const identity=await client.request<any>(definition.command),result=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence:0,expected_tick:0,ticks:1,inputs:[[]]}});
   assert.equal(result.failure?.code,'SDK_SYSTEM_FAILED');assert.equal(result.failure?.detail,'SDK_ENGINE_WRITE_DENIED');assert.equal(result.next_tick,0);
   const continued=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence:1,expected_tick:0,ticks:1,inputs:[[]]}});assert.equal(continued.failure?.code,'SDK_SESSION_FAILED');assert.deepEqual(continued.ticks,[]);assert.equal(continued.next_tick,0);
   const raw=join(out,'guest-owned-rejection.json');writeFileSync(raw,JSON.stringify({result,continued}));files.push(raw);return{raw,actualGuestWrite:'REJECTED',committedTick:0,continuation:'REJECTED'};
  }finally{await client.dispose();}
 }}
],['scripts/engine/check-r15-controller-attachment-admission.ts',...Object.keys(deps.metafile!.inputs),...rustInputs(),...nativeRuntimeEvidenceSources(),player,runtime,'docs/design/R15-CONTROLLER-ATTACHMENT-CONTRACT.json'],()=>[...files,...readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))]);
