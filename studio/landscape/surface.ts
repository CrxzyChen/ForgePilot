import type { MaterialGraph } from '../contracts/material-graph.ts';
import { validateMaterialGraph } from '../resource-validation/material-graph.ts';

type GraphNode = MaterialGraph['nodes'][number];
type NodeBody<T = GraphNode> = T extends GraphNode ? Omit<T, 'id'> : never;

/** Compiles authoring intent into the existing bounded material DAG; no runtime owner. */
export function surfaceBlendGraph(options: {
  layerResourceId: string;
  baseMeters: number;
  layerMeters: number;
  baseTint: [number, number, number];
  layerTint: [number, number, number];
  baseRoughness: number;
  layerRoughness: number;
  mask:
    | { kind: 'noise'; meters: number; bias: number; contrast: number }
    | {
        kind: 'height';
        low: number;
        high: number;
        noiseMeters: number;
        noiseStrength: number;
      };
}): MaterialGraph {
  const o = options;
  if (
    ![o.baseMeters, o.layerMeters].every(
      (n) => Number.isFinite(n) && n >= 0.1 && n <= 1000,
    ) ||
    ![o.baseRoughness, o.layerRoughness, ...o.baseTint, ...o.layerTint].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1,
    )
  )
    throw new Error('LANDSCAPE_SURFACE_PARAMETERS_INVALID');
  const nodes: MaterialGraph['nodes'] = [],
    n = (id: string, node: NodeBody) => {
      nodes.push({ id, ...node });
      return id;
    },
    c = (id: string, value: number | number[]) =>
      n(id, { op: 'constant', value }),
    input = (id: string, name: Extract<GraphNode, { op: 'input' }>['name']) =>
      n(id, { op: 'input', name }),
    mul = (id: string, a: string, b: string) => n(id, { op: 'multiply', a, b }),
    add = (id: string, a: string, b: string) => n(id, { op: 'add', a, b });
  const world = input('world', 'worldXZ');
  const uv0 = mul('base_uv', world, c('base_scale', 1 / o.baseMeters)),
    uv1 = mul('layer_uv', world, c('layer_scale', 1 / o.layerMeters));
  const base = mul(
    'base_tinted',
    n('base_sample', { op: 'sample', channel: 'baseColor', uv: uv0 }),
    c('base_tint', o.baseTint),
  );
  const layer = mul(
    'layer_tinted',
    n('layer_sample', { op: 'sample', channel: 'layer', uv: uv1 }),
    c('layer_tint', o.layerTint),
  );
  let mask: string;
  if (o.mask.kind === 'noise') {
    if (!Number.isFinite(o.mask.meters) || o.mask.meters < 0.1)
      throw new Error('LANDSCAPE_SURFACE_PARAMETERS_INVALID');
    const noise = n('noise', {
      op: 'noise',
      value: mul('noise_uv', world, c('noise_scale', 1 / o.mask.meters)),
    });
    mask = add(
      'mask',
      mul('contrast', noise, c('gain', o.mask.contrast)),
      c('bias', o.mask.bias),
    );
  } else {
    if (
      !Number.isFinite(o.mask.noiseMeters) ||
      o.mask.noiseMeters < 0.1 ||
      !(o.mask.high > o.mask.low) ||
      o.mask.high - o.mask.low < 0.0001
    )
      throw new Error('LANDSCAPE_SURFACE_PARAMETERS_INVALID');
    const y = n('height', {
      op: 'component',
      value: input('position', 'worldPosition'),
      channel: 'y',
    });
    const height = mul(
      'height_factor',
      add('relative_height', y, c('height_origin', -o.mask.low)),
      c('height_scale', 1 / (o.mask.high - o.mask.low)),
    );
    const noise = n('noise', {
      op: 'noise',
      value: mul('noise_uv', world, c('noise_scale', 1 / o.mask.noiseMeters)),
    });
    const jitter = mul(
      'jitter',
      add('centered_noise', noise, c('negative_half', -0.5)),
      c('noise_strength', o.mask.noiseStrength),
    );
    mask = add('mask', height, jitter);
  }
  n('color', { op: 'mix', a: base, b: layer, factor: mask });
  n('roughness', {
    op: 'mix',
    a: c('base_roughness', o.baseRoughness),
    b: c('layer_roughness', o.layerRoughness),
    factor: mask,
  });
  const graph: MaterialGraph = {
    version: 2,
    layerTexture: { resourceId: o.layerResourceId },
    nodes,
    outputs: { baseColor: 'color', roughness: 'roughness' },
  };
  validateMaterialGraph(graph);
  return graph;
}
