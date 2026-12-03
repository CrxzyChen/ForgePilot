import descriptor from '../../schemas/native-terrain-component.json' with {type:'json'};
export const TERRAIN_DESCRIPTOR=descriptor;
export type TerrainSurface={version:'native-terrain/1';revision:number;width:number;depth:number;columns:number;rows:number;h00:number;h10:number;h01:number;h11:number;uvScale:number;depressions:string};
