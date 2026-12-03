export type NativeUiProjectRaster = Readonly<{
  version:'native-ui-project-raster/1'; fontIdentity:string; scale:2;
  glyphs:readonly Readonly<{key:string;width:number;height:number;alpha:string}>[];
  runs:readonly Readonly<{node:string;width:number;height:number;baseline:number;
    glyphs:readonly Readonly<{key:string;x:number;y:number}>[]}>[];
}>;
