import mesh from '../../schemas/native-mesh-variants-component.json' with {type:'json'};
import water from '../../schemas/native-water-interaction-component.json' with {type:'json'};
import type {RuntimeAssetReference} from './runtime-session-protocol.ts';
export const MESH_VARIANTS_DESCRIPTOR=mesh;
export const WATER_INTERACTION_DESCRIPTOR=water;
export type MeshVariants={version:'native-mesh-variants/1';resources:RuntimeAssetReference[]};
export type WaterInteraction={version:'native-water-interaction/1';startTick:number;durationTicks:number;radius:number;speed:number;strength:number;foam:number;surfaceY:number;maxImpulses:number};
export type WaterImpulse={settings:WaterInteraction;origin:[number,number]};
