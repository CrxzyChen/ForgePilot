import type {AnimationMatrix} from './animation-bindings.ts';
export type NativeControllerAttachment = Readonly<{
 instance:string;object:string;component:string;socketId:string;localMatrix:AnimationMatrix;
}>;
export type NativeControllerAttachments = Readonly<{
 version:'native-controller-attachments/1';bindings:readonly NativeControllerAttachment[];
}>;
