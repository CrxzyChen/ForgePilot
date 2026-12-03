import type {NativeControllerAttachments} from '../contracts/native-controller-attachments.ts';
import type {AnimationMatrix} from '../contracts/animation-bindings.ts';
import {ProjectError} from '../contracts/project.ts';
import {invertAnimationMatrix} from '../engine-math/animation-math.ts';
export function attachmentError(context:string):never{throw new ProjectError('NATIVE_CONTROLLER_ATTACHMENT_INVALID',context);}
function record(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))attachmentError('Expected attachment record.');
 const r=value as Record<string,unknown>;if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))attachmentError('Unknown or missing attachment fields.');return r;
}
export function attachmentMatrix(value:unknown):AnimationMatrix{
 if(!Array.isArray(value)||value.length!==16||value.some(n=>typeof n!=='number'||!Number.isFinite(n)||!Number.isFinite(Math.fround(n))))attachmentError('Nonfinite attachment affine matrix.');
 try{invertAnimationMatrix(value as AnimationMatrix);}catch{attachmentError('Singular or nonaffine attachment matrix.');}return [...value] as AnimationMatrix;
}
export function copyNativeControllerAttachments(value:unknown):NativeControllerAttachments{
 const r=record(value,['version','bindings']);if(r.version!=='native-controller-attachments/1'||!Array.isArray(r.bindings)||r.bindings.length<1||r.bindings.length>32)attachmentError('Attachment version or binding budget.');
 const actors=new Set<string>(),objects=new Set<string>();
 const bindings=r.bindings.map(raw=>{const b=record(raw,['instance','object','component','socketId','localMatrix']);
  for(const key of ['instance','object','component','socketId'])if(typeof b[key]!=='string'||b[key].length>160||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(b[key]))attachmentError('Invalid semantic attachment '+key);
  if(!(b.instance as string).startsWith('animation-instance:')||!(b.socketId as string).startsWith('socket:')||actors.has(b.instance as string)||objects.has(b.object as string))attachmentError('Duplicate or invalid attachment actor/follower.');
  actors.add(b.instance as string);objects.add(b.object as string);
  return{instance:b.instance as string,object:b.object as string,component:b.component as string,socketId:b.socketId as string,localMatrix:attachmentMatrix(b.localMatrix)};
 });return{version:'native-controller-attachments/1',bindings};
}
