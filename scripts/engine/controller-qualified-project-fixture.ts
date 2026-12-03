import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerCanonical,controllerSha} from './controller-project-resource-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
/** Exact parent socket and bounded guest marker observation. Original joint2
 * fixtures and assertions remain unchanged. No runtime/SDK implementation here. */
export function createQualifiedControllerProjectFixture(parent:string){
 const f=createControllerProjectFixture(parent),doc=structuredClone(f.document),scene=structuredClone(f.scene),manifest=structuredClone(f.manifest);
 doc.runtimeSource.roots.definition.socket.boneId='bone:joint15';
 const poseHash=controllerSha(JSON.stringify(controllerCanonical(doc.runtimeSource.roots.definition)));
 doc.runtimeSource.deformations.constraints.poseSourceHash=poseHash;
 for(const object of scene.objects)for(const c of object.components)if(c.type==='animation:root-state')c.data.sourceHash=poseHash;
 const docText=JSON.stringify(doc,null,2)+'\n';manifest.animation.controllerHash=controllerSha(docText);
 let script=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');
 const anchor='ctx.setState({tick:ctx.tick,actors:32,materials:4});';assert(script.includes(anchor));
 script=script.replace(anchor,`const previous=ctx.getState() as any;ctx.setState({tick:ctx.tick,actors:32,materials:4,events:previous?.events??[]});`);
 assert(script.endsWith('}});\n'));
 script=script.slice(0,-6)+`},onEvent(event,ctx){
  if(event.sourceSystem==='engine:physics')return;
  const p=event.payload as any;if(event.type!=='core:animation-marker'||event.sourceSystem!=='engine:animation'||ctx.tick!==p.simulationTick)throw Error('incorrect marker callback');
  const state=ctx.getState() as any;const events=state.events??[];if(events.length>=256)throw Error('marker fixture observation budget');
  const actor=Number(String(p.instanceId).slice('animation-instance:r15-'.length)),marker=p.eventId==='animation-event:windup'?15:p.eventId==='animation-event:hit'?45:0;
  if(!Number.isInteger(actor)||actor<0||actor>=32||p.instanceId!=='animation-instance:r15-'+actor||!marker||p.clipTick!==marker)throw Error('incorrect semantic marker');
  events.push([ctx.tick,actor,p.epoch,p.cycle,marker]);ctx.setState({...state,events});
}});\n`;
 f.put('animations/controllers.json',docText);f.put(manifest.scene,scene);f.put('scripts/runtime.json',manifest);f.put('scripts/render-animation.ts',script);
 const definition=prepareNativeProjectDefinition(f.root);assert.equal(definition.controllerResources!.poseSourceHash,poseHash);
 return{...f,document:doc,documentText:docText,scene,manifest,definition,scope:'EXACT_PARENT_JOINT15_600TICK_FUNCTIONAL_FIXTURE_NOT_PERFORMANCE_QUALIFICATION'};
}
