import type { ControlMesh } from './control-mesh.ts';
import { validateControlUv, type ControlUv } from './control-mesh-uv.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function controlUvIslands(mesh: ControlMesh, uv: ControlUv) {
  const valid = validateControlUv(mesh, uv),
    rows = new Map(
      valid.map((f) => [
        f.faceId,
        new Map(f.corners.map((c) => [c.vertexId, c.uv])),
      ]),
    );
  const parents = new Map(mesh.faces.map((f) => [f.id, f.id]));
  const root = (id: string): string => {
    let r = id;
    while (parents.get(r) !== r) r = parents.get(r)!;
    while (id !== r) {
      const next = parents.get(id)!;
      parents.set(id, r);
      id = next;
    }
    return r;
  };
  const incidence = new Map<string, string[]>();
  for (const face of mesh.faces)
    for (const edge of face.edges) {
      const list = incidence.get(edge) ?? [];
      list.push(face.id);
      incidence.set(edge, list);
    }
  for (const edge of mesh.edges) {
    const faces = incidence.get(edge.id)!;
    if (faces.length !== 2) continue;
    const a = rows.get(faces[0])!,
      b = rows.get(faces[1])!;
    if (
      edge.vertices.every((id) =>
        a.get(id)!.every((n, i) => n === b.get(id)![i]),
      )
    ) {
      const x = root(faces[0]),
        y = root(faces[1]);
      if (x !== y) parents.set(x < y ? y : x, x < y ? x : y);
    }
  }
  const groups = new Map<string, string[]>();
  for (const face of mesh.faces) {
    const id = root(face.id),
      list = groups.get(id) ?? [];
    list.push(face.id);
    groups.set(id, list);
  }
  return [...groups.values()]
    .map((faceIds) => {
      faceIds.sort();
      const min: [number, number] = [Infinity, Infinity],
        max: [number, number] = [-Infinity, -Infinity];
      for (const id of faceIds)
        for (const p of rows.get(id)!.values())
          for (let i = 0; i < 2; i++) {
            min[i] = Math.min(min[i], p[i]);
            max[i] = Math.max(max[i], p[i]);
          }
      return { faceIds, min, max };
    })
    .sort((a, b) => (a.faceIds[0] < b.faceIds[0] ? -1 : 1));
}

/** Deterministic shelf packing with one common scale, preserving island proportions. */
export function packControlUv(
  mesh: ControlMesh,
  uv: ControlUv,
  padding: unknown,
): ControlUv {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_UV_PACK_INVALID',
      '/uvPadding',
      message,
    );
  };
  if (
    typeof padding !== 'number' ||
    !Number.isFinite(padding) ||
    padding < 0 ||
    padding >= 0.5
  )
    fail('Expected UV padding in [0, 0.5).');
  const gap = padding as number,
    islands = controlUvIslands(mesh, uv).map((island) => ({
      ...island,
      width: island.max[0] - island.min[0],
      height: island.max[1] - island.min[1],
    }));
  if (islands.some((i) => i.width <= 1e-12 || i.height <= 1e-12))
    fail('Degenerate UV island; project or unwrap it before packing.');
  islands.sort(
    (a, b) =>
      b.height - a.height ||
      b.width - a.width ||
      (a.faceIds[0] < b.faceIds[0] ? -1 : 1),
  );
  const place = (scale: number) => {
    const output: Array<{ x: number; y: number }> = [];
    let x = gap,
      y = gap,
      row = 0;
    for (const island of islands) {
      const w = island.width * scale,
        h = island.height * scale;
      if (x + w + gap > 1) {
        x = gap;
        y += row + gap;
        row = 0;
      }
      if (x + w + gap > 1 || y + h + gap > 1) return null;
      output.push({ x, y });
      x += w + gap;
      row = Math.max(row, h);
    }
    return output;
  };
  if (!place(0))
    fail('Requested padding cannot fit all islands in one UV tile.');
  let low = 0,
    high = 1 / Math.max(...islands.map((i) => Math.max(i.width, i.height)));
  for (let i = 0; i < 48; i++) {
    const mid = (low + high) / 2;
    if (place(mid)) low = mid;
    else high = mid;
  }
  if (low <= 0) fail('No positive packing scale fits.');
  const placed = place(low)!,
    mapping = new Map<
      string,
      { x: number; y: number; min: [number, number] }
    >();
  islands.forEach((island, i) =>
    island.faceIds.forEach((id) =>
      mapping.set(id, { ...placed[i], min: island.min }),
    ),
  );
  return validateControlUv(
    mesh,
    uv.map((face) => {
      const p = mapping.get(face.faceId)!;
      return {
        ...face,
        corners: face.corners.map((c) => ({
          ...c,
          uv: [
            (c.uv[0] - p.min[0]) * low + p.x,
            (c.uv[1] - p.min[1]) * low + p.y,
          ] as [number, number],
        })),
      };
    }),
  );
}
