import type { ControlMesh } from '../../studio/model/control-mesh.ts';
/** Editable closed cage; production subdivision and smooth normals do the work. */
export function shadowSmoothCage(): ControlMesh {
  const positions = [
    [-1, -1, -1],
    [1, -1, -1],
    [1, 1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
    [1, -1, 1],
    [1, 1, 1],
    [-1, 1, 1],
  ];
  const loops = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [3, 7, 6, 2],
    [0, 4, 7, 3],
    [1, 2, 6, 5],
  ];
  const edgeMap = new Map<string, ControlMesh['edges'][number]>();
  const faces = loops.map((loop, i) => ({
    id: `face:${i}`,
    vertices: loop.map((v) => `vertex:${v}`),
    edges: loop.map((a, index) => {
      const b = loop[(index + 1) % loop.length],
        id = `edge:${Math.min(a, b)}-${Math.max(a, b)}`;
      edgeMap.set(id, {
        id,
        vertices: [`vertex:${Math.min(a, b)}`, `vertex:${Math.max(a, b)}`],
      });
      return id;
    }),
  }));
  return {
    schemaVersion: '1.0.0',
    vertices: positions.map((p, i) => ({
      id: `vertex:${i}`,
      position: p.map((n) => n * 1.25) as [number, number, number],
    })),
    edges: [...edgeMap.values()],
    faces,
  };
}
