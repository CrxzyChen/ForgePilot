import type { NativeControllerResourceCatalog } from './native-controller-resources.ts';
export type NativeControllerActorWire = Readonly<{
  version:'native-animation-pose-snapshot/2';
  instance:string;sourceHash:string;committedTick:number;
  boneIds:readonly string[];nodeIds:readonly string[];poseIds:readonly string[];
  socketId:string;constraintHash:string;morphHash:string;morphBaseHash:string;
  morphIds:readonly string[];
}>;
/** Private transport only. Public snapshots remain native-controller-render/1. */
export type NativeControllerWire = Readonly<{
  version:'native-controller-f64/1';
  catalog:NativeControllerResourceCatalog;
  observation:Readonly<{version:'native-animation-pose-observation/1';session:string;revision:string;tick:number;actors:readonly NativeControllerActorWire[]}>;
  values:ArrayBuffer;
}>;
