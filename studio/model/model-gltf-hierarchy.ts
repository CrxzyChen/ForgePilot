import { composeModelMatrix, multiplyModelMatrices } from './model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Private adapter topology. Source indices must be mapped to persisted semantic IDs before authoring. */
export function readStaticGltfHierarchy(
  document: Record<string, unknown>,
  selectedScene?: number,
) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_GLTF_HIERARCHY_INVALID',
      '/nodes',
      message,
    );
  };
  const table = (value: unknown, limit: number): Record<string, unknown>[] => {
    if (
      !Array.isArray(value) ||
      value.length > limit ||
      value.some((v) => !v || typeof v !== 'object' || Array.isArray(v))
    )
      return fail('Missing or invalid bounded object table.');
    return value;
  };
  const nodes = table(document.nodes, 2048),
    scenes = table(document.scenes, 256);
  const meshes =
    document.meshes === undefined ? [] : table(document.meshes, 250);
  const index = (value: unknown, size: number) => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value >= size
    )
      return fail('Invalid source node/mesh/scene reference.');
    return value;
  };
  const tuple = (
    value: unknown,
    width: number,
    fallback: number[],
  ): number[] => {
    if (value === undefined) return fallback;
    if (
      !Array.isArray(value) ||
      value.length !== width ||
      value.some((v) => typeof v !== 'number' || !Number.isFinite(v))
    )
      return fail('Invalid transform tuple.');
    return value;
  };
  const local = nodes.map((node) => {
    if (
      node.skin !== undefined ||
      node.weights !== undefined ||
      node.extensions !== undefined ||
      node.camera !== undefined
    )
      fail(
        'Skin, morph, camera or extended nodes require a supported conversion.',
      );
    if (
      node.name !== undefined &&
      (typeof node.name !== 'string' || node.name.length > 4096)
    )
      fail('Invalid node name.');
    if (node.mesh !== undefined) index(node.mesh, meshes.length);
    if (node.matrix !== undefined) {
      if (
        node.translation !== undefined ||
        node.rotation !== undefined ||
        node.scale !== undefined
      )
        fail('A node cannot combine matrix and TRS.');
      const values = tuple(node.matrix, 16, []);
      if (
        values[3] !== 0 ||
        values[7] !== 0 ||
        values[11] !== 0 ||
        values[15] !== 1
      )
        fail('Node matrix must be affine.');
      const axes = [
        values.slice(0, 3),
        values.slice(4, 7),
        values.slice(8, 11),
      ].map((axis) => {
        const length = Math.hypot(...axis);
        if (!Number.isFinite(length)) fail('Matrix scale overflow.');
        return length ? axis.map((value) => value / length) : axis;
      });
      for (const [a, b] of [
        [0, 1],
        [0, 2],
        [1, 2],
      ])
        if (
          Math.abs(
            axes[a].reduce((sum, value, i) => sum + value * axes[b][i], 0),
          ) > 1e-5
        )
          fail('Node matrix has shear and is not TRS.');
      return values;
    }
    const t = tuple(node.translation, 3, [0, 0, 0]),
      r = tuple(node.rotation, 4, [0, 0, 0, 1]),
      s = tuple(node.scale, 3, [1, 1, 1]);
    if (Math.abs(Math.hypot(...r) - 1) > 0.0001)
      fail('Node quaternion must be normalized.');
    return composeModelMatrix(
      t,
      r.map((value) => value / Math.hypot(...r)),
      s,
    );
  });
  const parents = Array.from({ length: nodes.length }, () => -1);
  const children = nodes.map((node, parent) => {
    if (node.children === undefined) return [];
    if (!Array.isArray(node.children) || node.children.length > 2048)
      return fail('Invalid children list.');
    return node.children.map((child) => {
      const at = index(child, nodes.length);
      if (parents[at] !== -1)
        fail(
          'A node cannot have multiple parents or duplicate child references.',
        );
      parents[at] = parent;
      return at;
    });
  });
  const colors = Array.from({ length: nodes.length }, () => 0);
  const heights = Array.from({ length: nodes.length }, () => 0);
  const visit = (at: number, depth: number): number => {
    if (depth > 128) fail('Node hierarchy exceeds depth budget.');
    if (colors[at] === 1) fail('Node hierarchy contains a cycle.');
    if (colors[at] === 2) return heights[at];
    colors[at] = 1;
    let height = 1;
    for (const child of children[at])
      height = Math.max(height, 1 + visit(child, depth + 1));
    if (height > 129) fail('Node hierarchy exceeds depth budget.');
    heights[at] = height;
    colors[at] = 2;
    return height;
  };
  for (let at = 0; at < nodes.length; at++) visit(at, 0);
  const rootsByScene = scenes.map((scene) => {
    if (scene.nodes === undefined) return [];
    if (!Array.isArray(scene.nodes) || scene.nodes.length > 2048)
      return fail('Invalid scene roots.');
    const roots = scene.nodes.map((value) => index(value, nodes.length));
    if (
      new Set(roots).size !== roots.length ||
      roots.some((at) => parents[at] !== -1)
    )
      fail('Scene roots must be unique parentless nodes.');
    return roots;
  });
  const sceneIndex = index(
    selectedScene === undefined
      ? document.scene === undefined
        ? 0
        : document.scene
      : selectedScene,
    scenes.length,
  );
  const result: {
    adapterNodeIndex: number;
    adapterParentIndex: number | null;
    adapterMeshIndex: number | null;
    name: string;
    localMatrix: number[];
    worldMatrix: number[];
  }[] = [];
  const traverse = (at: number, world: number[], depth: number) => {
    if (depth > 128) fail('Selected hierarchy exceeds depth budget.');
    const matrix = multiplyModelMatrices(world, local[at]);
    if (matrix.some((value) => !Number.isFinite(value)))
      fail('World transform overflow.');
    result.push({
      adapterNodeIndex: at,
      adapterParentIndex: parents[at] === -1 ? null : parents[at],
      adapterMeshIndex:
        nodes[at].mesh === undefined
          ? null
          : index(nodes[at].mesh, meshes.length),
      name: typeof nodes[at].name === 'string' ? nodes[at].name : '',
      localMatrix: local[at],
      worldMatrix: matrix,
    });
    for (const child of children[at]) traverse(child, matrix, depth + 1);
  };
  for (const root of rootsByScene[sceneIndex])
    traverse(root, composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]), 0);
  return { sceneIndex, nodes: result };
}
