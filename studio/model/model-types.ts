import type { ModelMaterial } from '../contracts/material-source.ts';
export const MODEL_RECIPE_VERSION = '1.0.0' as const;
export const MODEL_GENERATOR_VERSION = 'forgepilot-static-1' as const;

export type Scalar =
  | number
  | { parameter: string }
  | {
      op: 'add' | 'subtract' | 'multiply' | 'divide';
      left: Scalar;
      right: Scalar;
    };

export type ModelTexturePreview = {
  resourceId: string;
  mimeType: 'image/png' | 'image/jpeg';
  sha256: string;
  width: number;
  height: number;
  decodedBytes: number;
  hasTransparency: boolean;
  dataUrl: string;
};
export type Scalar3 = [Scalar, Scalar, Scalar];
export type Geometry =
  | import('./model-sweep.ts').SweepGeometry
  | import('./model-loft.ts').LoftGeometry
  | { kind: 'box'; size: Scalar3 }
  | { kind: 'plane'; size: [Scalar, Scalar] }
  | {
      kind: 'sphere';
      radius: Scalar;
      segments: number;
      rings: number;
      shading?: 'flat' | 'smooth';
    }
  | { kind: 'cylinder'; radius: Scalar; height: Scalar; segments: number }
  | { kind: 'extrusion'; outline: [number, number][]; depth: Scalar }
  | {
      kind: 'controlMesh';
      mesh: ControlMesh;
      shading?: 'flat' | 'smooth';
      subdivision?: number;
      creaseEdges?: string[];
      uv?: import('./control-mesh-uv.ts').ControlUv;
      frames?: import('./control-mesh-frames.ts').ControlFrames;
    };
export interface ModelPart {
  id: string;
  name: string;
  parentId: string | null;
  materialId: string;
  geometry: Geometry;
  transform: {
    translation: Scalar3;
    rotation: [number, number, number, number];
    scale: Scalar3;
  };
  array?: { instanceIds: string[]; step: Scalar3 };
}
export interface ModelRecipe {
  schemaVersion: typeof MODEL_RECIPE_VERSION | '1.1.0' | '1.2.0';
  generatorVersion: typeof MODEL_GENERATOR_VERSION | 'forgepilot-static-2' | 'forgepilot-static-3';
  modelId: string;
  name: string;
  units: 'meters';
  /** Historical provenance, not a live source dependency or license attestation. */
  origin?: {
    kind: 'independent-copy';
    modelId: string;
    path: string;
    sourceHash: string;
  };
  coordinateSystem: 'right-handed-y-up';
  parameters: { id: string; value: Scalar }[];
  parts: ModelPart[];
  materials: ModelMaterial[];
}

import type { ControlMesh } from './control-mesh.ts';

