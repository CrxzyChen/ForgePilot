import type { MaterialGraph } from '../contracts/material-graph.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Pure bounded graph admission. Native resource admission repeats these checks. */
export function validateMaterialGraph(
  value: unknown,
): asserts value is MaterialGraph {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'MATERIAL_GRAPH_INVALID',
      `/material/graph${path}`,
      message,
    );
  };
  const object = (v: unknown, path: string): Record<string, unknown> => {
    if (!v || typeof v !== 'object' || Array.isArray(v))
      fail(path, 'Expected object.');
    return v as Record<string, unknown>;
  };
  const fields = (
    v: Record<string, unknown>,
    names: string[],
    path: string,
  ) => {
    if (
      Object.keys(v).length !== names.length ||
      names.some((k) => !Object.hasOwn(v, k))
    )
      fail(path, `Expected exactly: ${names.join(', ')}.`);
  };
  const id = (v: unknown, path: string): string => {
    if (typeof v !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(v))
      fail(path, 'Expected bounded node ID.');
    return v as string;
  };
  const g = object(value, '');
  if (![1, 2].includes(g.version as number)) fail('/version', 'Unsupported material graph version.');
  fields(g, g.version === 2 ? ['version', 'nodes', 'outputs', 'layerTexture'] : ['version', 'nodes', 'outputs'], '');
  if (g.version === 2) {
    const texture = object(g.layerTexture, '/layerTexture');
    fields(texture, ['resourceId'], '/layerTexture');
    if (typeof texture.resourceId !== 'string' || texture.resourceId.length > 160 || !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(texture.resourceId))
      fail('/layerTexture', 'Expected stable image resource ID.');
  }
  if (!Array.isArray(g.nodes) || g.nodes.length < 1 || g.nodes.length > 64)
    fail('/nodes', 'Expected 1–64 nodes.');
  const nodes = new Map<string, Record<string, unknown>>();
  for (const [i, v] of (g.nodes as unknown[]).entries()) {
    const node = object(v, `/nodes/${i}`),
      key = id(node.id, `/nodes/${i}/id`);
    if (nodes.has(key)) fail(`/nodes/${i}/id`, 'Duplicate node ID.');
    nodes.set(key, node);
  }
  const types = new Map<string, number>(),
    visiting = new Set<string>();
  const visit = (reference: unknown, path: string): number => {
    const key = id(reference, path),
      n = nodes.get(key),
      p = `/nodes/${key}`;
    if (!n) return fail(path, 'Missing node.');
    if (types.has(key)) return types.get(key)!;
    if (visiting.has(key)) return fail(path, 'Cycle in material graph.');
    visiting.add(key);
    let type: number;
    switch (n.op) {
      case 'constant': {
        fields(n, ['id', 'op', 'value'], p);
        const values = Array.isArray(n.value) ? n.value : [n.value];
        if (
          (Array.isArray(n.value) && ![2, 3].includes(values.length)) ||
          values.some(
            (v) =>
              typeof v !== 'number' ||
              !Number.isFinite(v) ||
              Math.abs(v) > 10000,
          )
        )
          fail(`${p}/value`, 'Expected finite scalar, vec2 or vec3 in ±10000.');
        type = values.length;
        break;
      }
      case 'input': {
        fields(n, ['id', 'op', 'name'], p);
        const inputs: Record<string, number> = {
          time: 1,
          uv: 2,
          worldPosition: 3,
          baseColor: 3,
          emissive: 3,
          roughness: 1,
          ...(g.version === 2 ? { worldXZ: 2, localXZ: 2, worldNormal: 3 } : {}),
        };
        if (typeof n.name !== 'string' || !Object.hasOwn(inputs, n.name))
          fail(`${p}/name`, 'Unsupported input.');
        type = inputs[n.name as string];
        break;
      }
      case 'add':
      case 'multiply': {
        fields(n, ['id', 'op', 'a', 'b'], p);
        const a = visit(n.a, `${p}/a`),
          b = visit(n.b, `${p}/b`);
        if (a !== b && !(n.op === 'multiply' && (a === 1 || b === 1)))
          fail(p, 'Operand type mismatch.');
        type = Math.max(a, b);
        break;
      }
      case 'sin':
      case 'saturate':
      case 'abs':
        if (n.op === 'abs' && g.version !== 2) fail(p, 'Requires graph /2.');
        fields(n, ['id', 'op', 'value'], p);
        type = visit(n.value, `${p}/value`);
        break;
      case 'noise':
        fields(n, ['id', 'op', 'value'], p);
        if (g.version !== 2 || visit(n.value, `${p}/value`) !== 2) fail(p, 'Noise requires graph /2 and vec2.');
        type = 1;
        break;
      case 'sample':
        fields(n, ['id', 'op', 'channel', 'uv'], p);
        if (g.version !== 2 || !['baseColor', 'layer'].includes(n.channel as string) || visit(n.uv, `${p}/uv`) !== 2)
          fail(p, 'Sample requires graph /2, color channel and vec2 UV.');
        type = 3;
        break;
      case 'component': {
        fields(n, ['id', 'op', 'value', 'channel'], p);
        const t = visit(n.value, `${p}/value`),
          c = ['x', 'y', 'z'].indexOf(n.channel as string);
        if (t === 1 || c < 0 || c >= t) fail(p, 'Component outside vector.');
        type = 1;
        break;
      }
      case 'mix': {
        fields(n, ['id', 'op', 'a', 'b', 'factor'], p);
        const a = visit(n.a, `${p}/a`),
          b = visit(n.b, `${p}/b`),
          f = visit(n.factor, `${p}/factor`);
        if (a !== b || f !== 1)
          fail(p, 'Mix needs equal value types and scalar factor.');
        type = a;
        break;
      }
      default:
        return fail(`${p}/op`, 'Unsupported operation.');
    }
    visiting.delete(key);
    types.set(key, type);
    return type;
  };
  const outputs = object(g.outputs, '/outputs');
  if (!Object.keys(outputs).length)
    fail('/outputs', 'At least one output required.');
  for (const [key, ref] of Object.entries(outputs)) {
    if (!['baseColor', 'emissive', 'roughness'].includes(key))
      fail(`/outputs/${key}`, 'Unsupported output.');
    if (visit(ref, `/outputs/${key}`) !== (key === 'roughness' ? 1 : 3))
      fail(`/outputs/${key}`, 'Output type mismatch.');
  }
  if (types.size !== nodes.size)
    fail('/nodes', 'Unused nodes are not admitted.');
  if (g.version === 2 && ![...nodes.values()].some(n => n.op === 'sample' && n.channel === 'layer'))
    fail('/layerTexture', 'Unused layer resource.');
  if ([...nodes.values()].filter(n => n.op === 'sample').length > 4) fail('/nodes', 'At most four explicit texture samples.');
}

export function validateGraphSurface(material: {
  graph?: unknown;
  pbr?: unknown;
  water?: unknown;
  toon?: unknown;
  outline?: unknown;
  alphaMode?: string;
  baseColor: number[];
}) {
  if (material.graph === undefined) return;
  validateMaterialGraph(material.graph);
  if (
    !material.pbr ||
    material.water !== undefined ||
    material.toon !== undefined ||
    material.outline !== undefined ||
    (material.alphaMode ?? 'OPAQUE') !== 'OPAQUE' ||
    material.baseColor[3] !== 1
  )
    throw new ModelDocumentError(
      'MATERIAL_GRAPH_COMBINATION',
      '/material/graph',
      'Graph /1 requires opaque PBR without water, Toon or outline.',
    );
}
