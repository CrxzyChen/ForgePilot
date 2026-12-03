import type { Vector3 } from './model-geometry.ts';

export interface ModelSurfaceNode {
  nodeId: string;
  name: string;
  boundaryEdges: number;
  nonManifoldEdges: number;
  inconsistentWindingEdges: number;
  degenerateTriangles: number;
  boundaryRegions: number;
  largestBoundaries: {
    bounds: { min: Vector3; max: Vector3 };
    length: number;
    edges: number;
    closedLoop: boolean;
  }[];
}

/** Diagnostic measurements are in the source node's local metre coordinates. */
export interface ModelSurfaceReport {
  version: 'model-surface-inspection/1';
  nodes: ModelSurfaceNode[];
}
