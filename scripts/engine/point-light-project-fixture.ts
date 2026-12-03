import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { SceneDocument, SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';

/** Fresh ordinary source fixture for the implemented R15 point-light subset.
 * This seven-object fixture never replaces the frozen512/32 qualification. */
export function createPointLightProject(parent: string, name = 'point-light-project') {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(parent, 'manager-' + name), engineVersion: '0.4.0-preview.1' });
  const { root } = manager.createProject({ parentDirectory: parent, directoryName: name, name: 'Selected point light', preset: 'empty-3d', initializeGit: false });
  manager.closeProject();
  const put = (path: string, value: unknown) => writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
  const manifest = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
  const builtin = ['core:transform3d','render:camera3d','render:mesh3d','render:material','render:point-light'];
  const descriptors = nativeBuiltinComponents(builtin, 'game-project/9');
  const component = (type: string) => ({ id: 'instance:' + type.split(':')[1], type, enabled: true,
    data: Object.fromEntries(descriptors.find(d => d.type === type)!.fields.map(f => [f.name, structuredClone(f.default)])) });
  const object = (id: string, order: number): SceneObjectDocument => ({ id, name: id, parentId: null, enabled: true, visible: true, locked: false, order,
    components: [component('core:transform3d')] });
  const rootObject = object('fixture:root',0); rootObject.components[0]!.data.position = {x:5,y:0,z:0};
  const points = Array.from({length:4},(_,i) => {
    const light=object('fixture:point'+i,i+1); light.parentId=i===0?rootObject.id:null;
    light.components[0]!.data.position={x:i===0?-5:30+i,y:0,z:4}; light.components.push(component('render:point-light'));
    light.components[1]!.data={color:i===0?'#ff0000':'#ffffff',intensity:4,radius:i===0?20:1}; return light;
  });
  const mesh=object('fixture:mesh',5); mesh.components.push(component('render:mesh3d'),component('render:material'));
  mesh.components[2]!.data.color='#ffffff'; mesh.components[2]!.data.roughness=.5;
  const camera=object('fixture:camera',6); camera.components[0]!.data.position={x:0,y:0,z:8}; camera.components.push(component('render:camera3d'));
  camera.components[1]!.data.far=100;
  camera.components[1]!.data.clearColor='#000000';
  const scene:SceneDocument={schemaVersion:'2.0.0-alpha.1',id:'scene:r15-point-source',name:'Selected point source',space:'3d',objects:[rootObject,...points,mesh,camera]};
  const code=`import { defineSystem } from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===1){ctx.writeField('fixture:root','instance:transform3d','/position/x',6);ctx.writeField('fixture:point0','instance:point-light','/color','#00ff00');}
 if(ctx.tick===2){try{ctx.writeField('fixture:point0','instance:point-light','/radius',0);}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({rejected:true});return;}throw e;}throw Error('constraint bypass');}
 if(ctx.tick===3)ctx.writeObjectState!('fixture:point0',{...ctx.readObject!('fixture:point0').local,visible:false});
 if(ctx.tick===4){ctx.writeObjectState!('fixture:point0',{...ctx.readObject!('fixture:point0').local,visible:true});ctx.setComponentEnabled('fixture:point0','instance:point-light',false);}
 if(ctx.tick===5)ctx.setComponentEnabled('fixture:point0','instance:point-light',true);
 if(ctx.tick===6)ctx.destroy('fixture:point3');
 if(ctx.tick===7)ctx.writeField('fixture:root','instance:transform3d','/position/x',7);
}});`;
  Object.assign(manifest,{version:'game-project/9',rendering:{version:'native-scene-render/1'},builtin_components:builtin,
    registry:'capabilities/components.json',modules:[{id:'fixture:module',source:'scripts/light.ts'}],
    systems:[{id:'fixture:system',module:'fixture:module',export:'update',object_namespace:'fixture',writable:
      scene.objects.flatMap(o=>o.components.map(c=>({object:o.id,component:c.id})))}],input_actions:{},seed:1501,prefabs:[]});
  put(manifest.scene,scene); put('scripts/runtime.json',manifest); put('scripts/light.ts',code);
  put('capabilities/components.json',{schemaVersion:'2.0.0-alpha.1',components:[]}); put('input/actions.json',{schemaVersion:'2.0.0-alpha.1',actions:[]});
  return {root,scene,manifest,put,files:['scripts/runtime.json','scripts/light.ts',manifest.scene,'capabilities/components.json','input/actions.json'].map(p=>join(root,p))};
}
