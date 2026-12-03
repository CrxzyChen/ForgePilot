import type { Vector3 } from '../contracts/model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import {
  controlFrameMeshHash,
  validateControlFrames,
  type ControlFrames,
} from './control-mesh-frames.ts';
import { validateControlMesh, type ControlMesh } from './control-mesh.ts';

const sub = (a: Vector3, b: Vector3): Vector3 => [
  a[0] - b[0],
  a[1] - b[1],
  a[2] - b[2],
];
const dot = (a: Vector3, b: Vector3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vector3): Vector3 => {
  const length = Math.hypot(...a);
  return [a[0] / length, a[1] / length, a[2] / length];
};
type Wedge = [next: string, previous: string];
type Positions = Map<string, Vector3>;

function ring(id: string, wedges: Wedge[], positions: Positions) {
  const center = positions.get(id)!;
  const spokes = new Map<string, Vector3>();
  const area: Vector3 = [0, 0, 0];
  const sectors = wedges.map(([next, previous]) => {
    const a = sub(positions.get(next)!, center);
    const b = sub(positions.get(previous)!, center);
    spokes.set(next, a);
    spokes.set(previous, b);
    const sector = cross(a, b);
    for (let k = 0; k < 3; k++) area[k] += sector[k];
    return sector;
  });
  return { area, sectors, spokes };
}

/** One rotation per control vertex keeps both smooth corners and authored hard edges coherent. */
function ringRotation(
  id: string,
  wedges: Wedge[],
  old: Positions,
  next: Positions,
) {
  const a = ring(id, wedges, old),
    b = ring(id, wedges, next);
  let z0 = a.area,
    z1 = b.area;
  let bestSector = 0,
    sectorWeight = 0;
  for (let i = 0; i < wedges.length; i++) {
    const weight = Math.hypot(...a.sectors[i]);
    if (weight > sectorWeight && Math.hypot(...b.sectors[i]) > 0) {
      bestSector = i;
      sectorWeight = weight;
    }
  }
  // Opposing surface sectors can cancel at a sharp fold. Use the same sector on both sides.
  if (
    Math.hypot(...z0) <= 1e-10 * Math.hypot(...a.sectors[bestSector]) ||
    Math.hypot(...z1) <= 1e-10 * Math.hypot(...b.sectors[bestSector])
  ) {
    z0 = a.sectors[bestSector];
    z1 = b.sectors[bestSector];
  }
  const fail = (): never => {
    throw new ModelDocumentError(
      'CONTROL_MESH_FRAMES_INVALID',
      '/frames/corners',
      `The surface around ${id} has no stable orientation after this edit.`,
    );
  };
  if (!Math.hypot(...z0) || !Math.hypot(...z1)) return fail();
  z0 = unit(z0);
  z1 = unit(z1);
  // Anchor the tangent axis to the same edge, projected into each local tangent plane.
  let weight = 0,
    anchor = '';
  let y0: Vector3 = [0, 0, 0],
    y1: Vector3 = [0, 0, 0];
  for (const [edge, v] of a.spokes) {
    const p = cross(z0, v),
      q = cross(z1, b.spokes.get(edge)!);
    const length = Math.hypot(...p);
    if (
      Math.hypot(...q) > 1e-10 * Math.hypot(...b.spokes.get(edge)!) &&
      (length > weight || (length === weight && edge < anchor))
    ) {
      weight = length;
      anchor = edge;
      y0 = p;
      y1 = q;
    }
  }
  if (!weight) return fail();
  y0 = unit(y0);
  y1 = unit(y1);
  const x0 = cross(y0, z0),
    x1 = cross(y1, z1);
  if (
    [x0, y0, z0].every(
      (axis, k) => Math.hypot(...sub(axis, [x1, y1, z1][k])) < 1e-13,
    )
  )
    return;
  return (v: Vector3): Vector3 => {
    const x = dot(v, x0),
      y = dot(v, y0),
      z = dot(v, z0);
    return [0, 1, 2].map((k) => x * x1[k] + y * y1[k] + z * z1[k]) as Vector3;
  };
}

/** Only used by positional edits. Topology and the incoming frame fingerprint must already agree. */
export function moveControlFrames(
  before: ControlMesh,
  after: ControlMesh,
  frames: ControlFrames,
): void {
  validateControlFrames(before, frames);
  validateControlMesh(after);
  const old = new Map(before.vertices.map((v) => [v.id, v.position]));
  const next = new Map(after.vertices.map((v) => [v.id, v.position]));
  const moved = new Set(
    after.vertices
      .filter((v) => v.position.some((n, k) => n !== old.get(v.id)![k]))
      .map((v) => v.id),
  );
  if (!moved.size) return;
  const affected = new Set(moved);
  for (const {
    vertices: [a, b],
  } of after.edges) {
    if (moved.has(a)) affected.add(b);
    if (moved.has(b)) affected.add(a);
  }
  const wedges = new Map<string, Wedge[]>([...affected].map((id) => [id, []]));
  for (const { vertices } of after.faces)
    vertices.forEach((id, i) => {
      wedges
        .get(id)
        ?.push([
          vertices[(i + 1) % vertices.length],
          vertices[(i + vertices.length - 1) % vertices.length],
        ]);
    });
  const rotations = new Map(
    [...wedges].map(([id, fan]) => [id, ringRotation(id, fan, old, next)]),
  );
  for (const face of frames.faces)
    for (const corner of face.corners) {
      const rotate = rotations.get(corner.vertexId);
      if (!rotate) continue;
      corner.normal = rotate(corner.normal);
      if (corner.tangent) {
        const [x, y, z, w] = corner.tangent;
        corner.tangent = [...rotate([x, y, z]), w];
      }
    }
  frames.meshHash = controlFrameMeshHash(after);
}
