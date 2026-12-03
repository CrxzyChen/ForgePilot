import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('work/reference-studies/mihoyo-mmd/sample-02');
const model = JSON.parse(readFileSync(join(root, 'geometry.json'), 'utf8'));
const reports = [];
for (const name of ['面', '面1', '目', '白目', '眉', '睫', '口舌', '齿']) {
  const mat = model.materials.find((m) => m.name === name);
  assert(mat);
  const ids = model.indices.slice(mat.offset, mat.offset + mat.triangles * 3);
  assert.equal(ids.length, mat.triangles * 3);
  const edges = new Map(),
    neighbors = new Map();
  for (let i = 0; i < ids.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = ids[i + j],
        b = ids[i + ((j + 1) % 3)],
        key = [a, b].sort((x, y) => x - y).join(':');
      edges.set(key, (edges.get(key) || 0) + 1);
      if (!neighbors.has(a)) neighbors.set(a, new Set());
      if (!neighbors.has(b)) neighbors.set(b, new Set());
      neighbors.get(a).add(b);
      neighbors.get(b).add(a);
    }
  const seen = new Set(),
    components = [];
  for (const id of neighbors.keys())
    if (!seen.has(id)) {
      const todo = [id];
      seen.add(id);
      let count = 0;
      while (todo.length) {
        const a = todo.pop();
        count++;
        for (const b of neighbors.get(a))
          if (!seen.has(b)) {
            seen.add(b);
            todo.push(b);
          }
      }
      components.push(count);
    }
  reports.push({
    material: name,
    triangles: mat.triangles,
    vertices: neighbors.size,
    components: components.sort((a, b) => b - a),
    boundaryEdges: [...edges.values()].filter((n) => n === 1).length,
    nonManifoldEdges: [...edges.values()].filter((n) => n > 2).length,
  });
}
const result = {
  scope:
    'Read-only aggregate inspection; no vertex coordinates or model parts exported',
  caveat:
    'PMX is triangulated; split vertices and material boundaries are not original DCC edge-loop evidence',
  materials: reports,
};
writeFileSync(
  join(root, 'face-topology-summary.json'),
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result));
