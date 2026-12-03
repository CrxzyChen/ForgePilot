import assert from 'node:assert/strict';
import{readFileSync}from'node:fs';import{join}from'node:path';
import{createControllerPerformanceProjectFixture}from'./controller-performance-project-fixture.ts';
import{prepareNativeProjectDefinition}from'../../studio/compiler/native-project-loader.ts';
/** Input companion only. Original parent hot fixture/SDK and counters unchanged. */
export function createControllerInputProjectFixture(parent:string){
 const f=createControllerPerformanceProjectFixture(parent),scene=structuredClone(f.scene),manifest=structuredClone(f.manifest),marker=scene.objects.find(o=>o.id==='static:mesh-496')!;
 assert.deepEqual(marker.components.find(c=>c.type==='core:transform3d')!.data.position,{x:1,y:0,z:15});
 assert.deepEqual(scene.objects.find(o=>o.id==='render:camera')!.components.find(c=>c.type==='core:transform3d')!.data.position,{x:0,y:25,z:40});
 marker.components.find(c=>c.type==='render:material')!.data.color='#e7b85d';
 manifest.input_actions={'render:marker':'number'};manifest.systems[0].writable.push({object:marker.id,component:'instance:material'});
 const file='scripts/render-animation.ts',source=readFileSync(join(f.root,file),'utf8'),anchor='onFixedUpdate(ctx){';assert(source.includes(anchor));
 f.put(file,source.replace(anchor,anchor+"\n const marker=ctx.readInput('render:marker')?'#23a1e7':'#e7b85d';\n if(ctx.readField('static:mesh-496','instance:material','/color')!==marker)ctx.writeField('static:mesh-496','instance:material','/color',marker);"));
 f.put(manifest.scene,scene);f.put('scripts/runtime.json',manifest);f.put('input/actions.json',{schemaVersion:'1.0.0',actions:[{id:'render:marker',bindings:['KeyD']}]});
 const definition=prepareNativeProjectDefinition(f.root);assert.equal(definition.controllerAttachments!.bindings.length,32);
 // Independent projection of a known front-face anchor, no renderer math calls.
 const sin=.5,cos=Math.sqrt(3)/2,dy=-25,dz=15.5-40,viewY=cos*dy-sin*dz,depth=-(sin*dy+cos*dz),cot=Math.sqrt(3);
 const pixelAnchor=[(1+cot/depth/(1280/720))*640,(1-viewY*cot/depth)*360] as const;
 assert(pixelAnchor.every(Number.isFinite));return{...f,scene,manifest,definition,pixelAnchor,scope:'UNCHANGED_PARENT_GEOMETRY_CONTROLLER_WORKLOAD_INPUT_COMPANION_ONE_EXISTING_STATIC_MARKER'};
}
