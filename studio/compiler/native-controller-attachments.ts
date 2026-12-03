import type {SceneDocument} from '../contracts/scene-documents.ts';
import type {NativeControllerAttachments} from '../contracts/native-controller-attachments.ts';
import type {NativeOpenCommand} from '../contracts/compiled-project.ts';
import {attachmentError} from '../resource-validation/native-controller-attachments.ts';
/** Cold authoring admission. Native ownership remains enforced by Runtime. */
export function prepareNativeControllerAttachments(attachments:NativeControllerAttachments,scene:SceneDocument,
 animation:NonNullable<NativeOpenCommand['animation']>,systems:NativeOpenCommand['systems']){
 if(scene.space!=='3d'&&scene.space!=='mixed')attachmentError('Controller attachments require root 3D followers.');
 const actors=new Map(animation.bindings.map(b=>[b.id,b.key.object])),objects=new Map(scene.objects.map(o=>[o.id,o]));
 const owned:NonNullable<NativeOpenCommand['engine_write_policy']>['components']=[];
 const definition=animation.roots?.definition;
 const rawSocket=definition&&typeof definition==='object'&&'socket' in definition?definition.socket:undefined;
 const socket=rawSocket&&typeof rawSocket==='object'&&'id' in rawSocket?rawSocket.id:undefined;
 for(const b of attachments.bindings){
  const o=objects.get(b.object),context=b.instance+'/'+b.object+'/'+b.component;
  if(!actors.has(b.instance)||b.socketId!==socket||[...actors.values()].includes(b.object)||!o||!o.enabled||o.parentId!==null||scene.objects.some(child=>child.parentId===o.id))attachmentError(context+': unknown actor/socket, disabled or hierarchical follower.');
  const transforms=o.components.filter(c=>c.type==='core:transform3d'),meshes=o.components.filter(c=>c.type==='render:mesh3d'),materials=o.components.filter(c=>c.type==='render:material');
  if(transforms.length!==1||!transforms[0]!.enabled||meshes.length!==1||!meshes[0]!.enabled||meshes[0]!.id!==b.component||materials.length>1||o.components.length!==transforms.length+meshes.length+materials.length||meshes[0]!.data.socketBinding!==undefined)attachmentError(context+': unsupported follower component set.');
  const keys=[{object:o.id,component:transforms[0]!.id},{object:o.id,component:b.component}];
  for(const s of systems)if(s.writable.some(k=>keys.some(owned=>owned.object===k.object&&owned.component===k.component))||s.object_namespace===o.id.split(':')[0])attachmentError(context+': conflicting writer '+s.id);
  owned.push(...keys);
 }return owned;
}
