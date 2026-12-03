import type {
  ModelSurfaceNode,
  ModelSurfaceReport,
} from '../contracts/model-surface.ts';
import type { Vector3 } from '../contracts/model-geometry.ts';

type Surface = {
  nodeId: string;
  name: string;
  geometry: { positions: readonly number[]; indices: readonly number[] };
};

/** Inspect admitted triangles only. Corners split along normals, UVs or materials
 * share geometric edges in the same source node. No coordinates are rounded.
 * Separate objects remain separate even when their rest-pose surfaces touch. */
export function inspectModelSurface(
  parts: Iterable<Surface>,
): ModelSurfaceReport {
  const nodes = new Map<string, Surface[]>();
  for (const part of parts) {
    const group = nodes.get(part.nodeId);
    if (group) group.push(part);
    else nodes.set(part.nodeId, [part]);
  }
  return {
    version: 'model-surface-inspection/1',
    nodes: Array.from(nodes.values(), inspectNode),
  };
}

function inspectNode(parts: Surface[]): ModelSurfaceNode {
  const { nodeId, name } = parts[0]!;
  const pointIds = new Map<string, number>();
  const points: Vector3[] = [];
  const edges = new Map<number, { count: number; direction: number }>();
  const stride = parts.reduce(
    (n, part) => n + part.geometry.positions.length / 3,
    1,
  );
  let degenerateTriangles = 0;
  const addEdge = (a: number, b: number) => {
    const key = Math.min(a, b) * stride + Math.max(a, b);
    const direction = a < b ? 1 : -1;
    const edge = edges.get(key);
    if (edge) {
      edge.count++;
      edge.direction += direction;
    } else edges.set(key, { count: 1, direction });
  };
  for (const {
    geometry: { positions, indices },
  } of parts) {
    const ids: number[] = [];
    for (let i = 0; i < positions.length; i += 3) {
      const p: Vector3 = [positions[i]!, positions[i + 1]!, positions[i + 2]!];
      const key = p.join(',');
      let id = pointIds.get(key);
      if (id === undefined) {
        id = points.length;
        points.push(p);
        pointIds.set(key, id);
      }
      ids.push(id);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = ids[indices[i]!]!,
        b = ids[indices[i + 1]!]!,
        c = ids[indices[i + 2]!]!;
      const pa = points[a]!,
        pb = points[b]!,
        pc = points[c]!;
      const ux = pb[0] - pa[0],
        uy = pb[1] - pa[1],
        uz = pb[2] - pa[2];
      const vx = pc[0] - pa[0],
        vy = pc[1] - pa[1],
        vz = pc[2] - pa[2];
      if (uy * vz === uz * vy && uz * vx === ux * vz && ux * vy === uy * vx) {
        degenerateTriangles++;
        continue;
      }
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
    }
  }
  const boundary = new Map<number, number[]>();
  let nonManifoldEdges = 0,
    inconsistentWindingEdges = 0,
    boundaryEdges = 0;
  const connect = (a: number, b: number) => {
    const list = boundary.get(a);
    if (list) list.push(b);
    else boundary.set(a, [b]);
  };
  for (const [key, edge] of edges) {
    if (edge.count === 1) {
      const a = Math.floor(key / stride),
        b = key % stride;
      connect(a, b);
      connect(b, a);
      boundaryEdges++;
    } else if (edge.count > 2) nonManifoldEdges++;
    else if (edge.direction !== 0) inconsistentWindingEdges++;
  }
  const visited = new Set<number>();
  const largestBoundaries: ModelSurfaceNode['largestBoundaries'] = [];
  let boundaryRegions = 0;
  for (const start of boundary.keys()) {
    if (visited.has(start)) continue;
    const stack = [start],
      min: Vector3 = [...points[start]!],
      max: Vector3 = [...min];
    let count = 0,
      length = 0,
      closedLoop = true;
    visited.add(start);
    while (stack.length) {
      const a = stack.pop()!,
        p = points[a]!,
        adjacent = boundary.get(a)!;
      if (adjacent.length !== 2) closedLoop = false;
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis]!, p[axis]!);
        max[axis] = Math.max(max[axis]!, p[axis]!);
      }
      for (const b of adjacent) {
        if (a < b) {
          const q = points[b]!;
          length += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
          count++;
        }
        if (!visited.has(b)) {
          visited.add(b);
          stack.push(b);
        }
      }
    }
    boundaryRegions++;
    largestBoundaries.push({
      bounds: { min, max },
      edges: count,
      length,
      closedLoop,
    });
    largestBoundaries.sort((a, b) => b.length - a.length);
    if (largestBoundaries.length > 3) largestBoundaries.pop();
  }
  return {
    nodeId,
    name,
    boundaryEdges,
    nonManifoldEdges,
    inconsistentWindingEdges,
    degenerateTriangles,
    boundaryRegions,
    largestBoundaries,
  };
}
