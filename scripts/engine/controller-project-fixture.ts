import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createControllerProjectResourceFixture,controllerCanonical,controllerSha} from './controller-project-resource-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
const hash=(v:unknown)=>controllerSha(JSON.stringify(controllerCanonical(v)));
/** Fresh authored controller project; admission is performed by compiler and actual Runtime, separately. */
export function createControllerProjectFixture(parent:string,materials:1|4=4){
  const f=createControllerProjectResourceFixture(parent,materials),scene=structuredClone(f.scene),manifest=structuredClone(f.manifest),document=structuredClone(f.document);
  const runtime=document.runtimeSource;
  runtime.roots.bindings.forEach(b=>{b.body=b.key.object;});
  for(const [i,b] of runtime.bindings.entries()){
    const object=scene.objects.find(o=>o.id===b.key.object)!;
    const clock=object.components.find(c=>c.type==='animation:clock')!;
    const phase=clock.data.positionTick as number;
    const add=(type:string,id:string,data:Record<string,unknown>)=>object.components.push({id,type,enabled:true,data});
    add('physics:collider3d','instance:collider',{shape:'capsule',isTrigger:false,size:{x:.5,y:1.5,z:.5},offset:{x:0,y:0,z:0},layer:'default'});
    add('physics:rigidbody3d','instance:body',{bodyType:'kinematic',velocity:{x:0,y:0,z:0},gravityScale:0,mass:1,linearDamping:0});
    add('animation:event-cursor','instance:events',{version:'native-animation-event-cursor/1',resourceHash:hash(runtime.events.definition),instanceId:b.id,
      clipId:'clip:idle',epoch:0,absoluteTick:phase,simulationTick:0});
    add('animation:controller','instance:controller',{version:'native-animation-motion-controller/1',definitionHash:hash(runtime.controllers.definition),
      instanceId:b.id,stateId:'state:idle',tick:0,timeAnchorTick:0,timeAnchorPosition:phase,timePosition:phase,speedNumerator:1,speedDenominator:1,playing:true,
      clipAnchorPosition:0,transitionId:'',transitionFrom:'',transitionTo:'',transitionStartPosition:0,transitionDurationTicks:0,transitionFromClipAnchorPosition:0,p_speed:0});
    add('animation:parameters','instance:parameters',{p_speed:0});
    add('animation:root-state','instance:root',{version:'native-animation-root-state/1',sourceHash:hash(runtime.roots.definition),instanceId:b.id,bodyId:b.key.object,tick:0,deltaX:0,deltaZ:0});
    add('animation:action-state','instance:action',{version:'native-animation-action-state/1',sourceHash:hash(runtime.actions.definition),instanceId:b.id,tick:0,clipId:'',anchorPosition:0,looping:false});
    add('animation:deformation-parameters','instance:deformation',{targetX:.5,targetY:.5+i*.001,targetZ:0,poleX:0,poleY:0,poleZ:1,weight:1,morphA:0,morphB:0});
  }
  manifest.physics={version:'native-scene-physics/1',dimension:'3d',gravity:[0,0,0],capacity:32,layers:[{name:'default',collidesWith:['default']}]};
  manifest.builtin_components.push('physics:collider3d','physics:rigidbody3d');
  const text=JSON.stringify(document,null,2)+'\n';f.put('animations/controllers.json',text);
  manifest.animation={version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json',controllerHash:controllerSha(text)};
  manifest.systems[0].writable.push(...runtime.bindings.flatMap(b=>['instance:parameters','instance:deformation'].map(component=>({object:b.key.object,component}))));
  let script=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');
  script=script.replace("if(ctx.tick===120||ctx.tick===240)ctx.controlAnimation({instance,control:{op:'play',clip:ctx.tick===120?'clip:walk':'clip:attack',looping:true}});",
    "if(ctx.tick===120)ctx.writeField(('actor:'+actor) as SemanticId,'instance:parameters','/p_speed',1);\n  if(ctx.tick===240)ctx.controlAnimation({instance,control:{op:'play',clip:'clip:attack',looping:true}});\n  ctx.writeField(('actor:'+actor) as SemanticId,'instance:deformation','/morphA',Math.sin(ctx.tick/30+actor)*.75);");
  f.put('scripts/render-animation.ts',script);f.put(manifest.scene,scene);f.put('scripts/runtime.json',manifest);
  const definition=prepareNativeProjectDefinition(f.root);
  return{...f,scene,manifest,document,documentText:text,controllerHash:controllerSha(text),definition,scope:'FULL_COMPILER_RESOURCES_ACTUAL_RUNTIME_ADMISSION_REQUIRED'};
}
