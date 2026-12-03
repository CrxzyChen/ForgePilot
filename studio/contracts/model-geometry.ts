import type { ModelMaterial } from './material-source.ts';

export type Vector3 = [number, number, number];
export interface ModelMesh {
  partId: string;
  sourcePartId: string;
  /** Derived published mapping back to the exact authored part/array instance. */
  sourceInstancePartId?: string;
  /** Opt-in derived corner mapping for unsplit authoring control vertices. */
  sourceVertexIds?: string[];
  materialId: string;
  positions: number[];
  normals: number[];
  /** Optional derived per-vertex tangent frame; never authoring topology IDs. */
  tangents?: number[];
  uvs: number[];
  indices: number[];
  bounds: { min: Vector3; max: Vector3 };
}
export interface ModelGeometryResult {
  modelId: string;
  generatorVersion: string;
  materials: ModelMaterial[];
  meshes: ModelMesh[];
  triangleCount: number;
  bounds: { min: Vector3; max: Vector3 } | null;
}

/** Derived, immutable preview output; no live renderer storage. */
export type ImportedModelGeometry = {
  geometry: ModelGeometryResult;
  textures: {
    imageHash: string;
    texCoord: number;
    sampler: {
      wrapS: number;
      wrapT: number;
      minFilter: number | null;
      magFilter: number | null;
    };
    resourceId: string;
  }[];
  materialSettings: { id: string; doubleSided: boolean }[];
  mirroredParts: string[];
};
