/** Authoring data only; generated shaders and device handles are never stored here. */
export type MaterialGraph = {
  version: 1 | 2;
  /** /2 only: one explicitly versioned auxiliary color image, never an emissive map. */
  layerTexture?: { resourceId: string };
  nodes: Array<
    { id: string } & (
      | { op: 'constant'; value: number | number[] }
      | {
          op: 'input';
          name:
            | 'time'
            | 'uv'
            | 'worldPosition'
            | 'worldXZ'
            | 'localXZ'
            | 'worldNormal'
            | 'baseColor'
            | 'emissive'
            | 'roughness';
        }
      | { op: 'add' | 'multiply'; a: string; b: string }
      | { op: 'sin' | 'saturate' | 'abs' | 'noise'; value: string }
      | { op: 'sample'; channel: 'baseColor' | 'layer'; uv: string }
      | { op: 'component'; value: string; channel: 'x' | 'y' | 'z' }
      | { op: 'mix'; a: string; b: string; factor: string }
    )
  >;
  outputs: { baseColor?: string; emissive?: string; roughness?: string };
};
