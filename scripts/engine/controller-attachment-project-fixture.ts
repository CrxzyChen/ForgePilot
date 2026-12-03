import {createQualifiedControllerProjectFixture} from './controller-qualified-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
/** New authored content selection. Original qualified and four-part fixtures stay unchanged. */
export function createControllerAttachmentProjectFixture(parent:string){
 const f=createQualifiedControllerProjectFixture(parent),scene=structuredClone(f.scene);
 const template=scene.objects.find(o=>o.id==='static:mesh-0')!;
 const bindings=Array.from({length:32},(_,actor)=>{
  const object=structuredClone(template);object.id='attachment:cube-'+actor;object.name='Socket follower '+actor;object.parentId=null;object.order=1000+actor;
  object.components=object.components.filter(c=>['core:transform3d','render:mesh3d','render:material'].includes(c.type));
  const transform=object.components.find(c=>c.type==='core:transform3d')!;
  transform.data={position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}};
  const mesh=object.components.find(c=>c.type==='render:mesh3d')!;mesh.data={...mesh.data,mesh:''};scene.objects.push(object);
  return{instance:'animation-instance:r15-'+actor,object:object.id,component:mesh.id,socketId:'socket:hand',localMatrix:[.15,0,0,0,0,.15,0,0,0,0,.15,0,0,0,0,1]};
 });
 const document={...f.document,version:'native-animation-controller/2',attachments:{version:'native-controller-attachments/1',bindings}},text=JSON.stringify(document,null,2)+'\n';
 const manifest={...f.manifest,animation:{...f.manifest.animation,controllerHash:controllerSha(text)}};
 f.put('animations/controllers.json',text);f.put(manifest.scene,scene);f.put('scripts/runtime.json',manifest);
 return{...f,scene,document,documentText:text,manifest};
}
