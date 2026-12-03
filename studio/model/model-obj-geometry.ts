import { ModelDocumentError } from '../contracts/model-error.ts';
import { triangulate } from './polygon-triangulation.ts';

type V3 = [number, number, number];
type Corner = { position: V3; uv: number[] | null; normal: V3 | null };
export type ObjGeometryPart = {
  name: string;
  material: string | null;
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
};

/** Private adapter indexes only; persistent semantic identities are assigned by import planning. */
export function readObjGeometry(
  source: Uint8Array,
  options: { missingNormals: 'reject' | 'generate-flat' },
) {
  const fail = (line: number, message: string): never => {
    throw new ModelDocumentError(
      'MODEL_OBJ_GEOMETRY_INVALID',
      `/lines/${line}`,
      message,
    );
  };
  if (source.byteLength > 128 * 1024 * 1024)
    fail(0, 'OBJ exceeds source budget.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(source);
  } catch {
    return fail(0, 'OBJ must be valid UTF-8.');
  }
  const vertices: V3[] = [],
    normals: V3[] = [],
    uvs: number[][] = [];
  const parts: ObjGeometryPart[] = [],
    libraries: string[] = [];
  let generatedNormals = false;
  let name = 'Object',
    material: string | null = null,
    current: ObjGeometryPart | null = null,
    triangles = 0;
  const number = (value: string, line: number) => {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))
      fail(line, 'Invalid numeric field.');
    const result = Number(value);
    if (!Number.isFinite(result) || Math.abs(result) > 1e12)
      fail(line, 'Non-finite or oversized coordinate.');
    return result;
  };
  const index = <T>(value: string, table: T[], line: number): T => {
    if (!/^-?[1-9]\d*$/.test(value))
      return fail(line, 'OBJ indices must be nonzero integers.');
    const n = Number(value),
      offset = n > 0 ? n - 1 : table.length + n;
    if (!Number.isSafeInteger(n) || offset < 0 || offset >= table.length)
      return fail(line, 'OBJ index outside the current table.');
    return table[offset];
  };
  for (const [lineIndex, raw] of text.split(/\r?\n/u).entries()) {
    const line = lineIndex + 1;
    if (raw.length > 65536) fail(line, 'OBJ line exceeds budget.');
    const trimmed = raw.split('#', 1)[0].trim();
    if (!trimmed) continue;
    const [kind, ...fields] = trimmed.split(/\s+/u);
    if (kind === 'v' || kind === 'vn') {
      if (fields.length !== 3)
        fail(
          line,
          'Expected three coordinates; vertex weights/colors require explicit conversion.',
        );
      const vector = fields.map((v) => number(v, line)) as V3;
      if (kind === 'vn') {
        const length = Math.hypot(...vector);
        if (length <= 1e-12) fail(line, 'Zero normal.');
        normals.push(vector.map((v) => v / length) as V3);
      } else vertices.push(vector);
    } else if (kind === 'vt') {
      if (fields.length !== 2)
        fail(line, 'Only two-component texture coordinates are supported.');
      uvs.push(fields.map((v) => number(v, line)));
    } else if (kind === 'o' || kind === 'g' || kind === 'usemtl') {
      const value = fields.join(' ');
      if (value.length > 256) fail(line, 'Name exceeds budget.');
      if (kind === 'usemtl') {
        if (!value) fail(line, 'Missing material name.');
        material = value;
      } else name = value || 'Object';
      current = null;
    } else if (kind === 'mtllib') {
      if (!fields.length) fail(line, 'Missing material library.');
      libraries.push(...fields);
      if (libraries.length > 256) fail(line, 'Too many material libraries.');
    } else if (kind === 's') {
      if (fields.length !== 1 || !/^(?:off|0|[1-9]\d*)$/.test(fields[0]))
        fail(line, 'Invalid smoothing group.');
      // Explicit normals are authoritative; flat generation is an explicit conversion.
    } else if (kind === 'f') {
      if (fields.length < 3 || fields.length > 256)
        fail(line, 'Faces require 3–256 corners.');
      const corners: Corner[] = fields.map((field) => {
        const tokens = field.split('/');
        if (
          tokens.length > 3 ||
          !tokens[0] ||
          (tokens.length === 2 && !tokens[1]) ||
          (tokens.length === 3 && !tokens[2])
        )
          fail(line, 'Invalid face corner.');
        return {
          position: index(tokens[0], vertices, line),
          uv: tokens[1] ? index(tokens[1], uvs, line) : null,
          normal: tokens[2] ? index(tokens[2], normals, line) : null,
        };
      });
      if (corners.some((c) => Boolean(c.uv) !== Boolean(corners[0].uv)))
        fail(line, 'Mixed UV presence in a face.');
      if (
        corners.some((c) => !c.normal) &&
        options.missingNormals !== 'generate-flat'
      )
        fail(line, 'Missing normals; select explicit flat generation.');
      if (corners.some((c) => !c.normal)) generatedNormals = true;
      const faceNormal: V3 = [0, 0, 0];
      for (let i = 0; i < corners.length; i++) {
        const a = corners[i].position,
          b = corners[(i + 1) % corners.length].position;
        faceNormal[0] += (a[1] - b[1]) * (a[2] + b[2]);
        faceNormal[1] += (a[2] - b[2]) * (a[0] + b[0]);
        faceNormal[2] += (a[0] - b[0]) * (a[1] + b[1]);
      }
      const length = Math.hypot(...faceNormal);
      if (length <= 1e-12) fail(line, 'Degenerate or self-intersecting face.');
      const normal = faceNormal.map((v) => v / length) as V3,
        origin = corners[0].position;
      const extent = Math.max(
        1,
        ...corners.flatMap((c) =>
          c.position.map((v, i) => Math.abs(v - origin[i])),
        ),
      );
      for (const c of corners)
        if (
          Math.abs(
            c.position.reduce(
              (sum, v, i) => sum + (v - origin[i]) * normal[i],
              0,
            ),
          ) >
          extent * 1e-7
        )
          fail(line, 'Non-planar polygon.');
      const axis = normal
        .map(Math.abs)
        .indexOf(Math.max(...normal.map(Math.abs)));
      const points = corners.map(
        (c) => c.position.filter((_, i) => i !== axis) as [number, number],
      );
      let faces = triangulate(points, `/lines/${line}`);
      // Tessellator returns CCW projected triangles; restore the source 3D winding.
      if (normal[axis] * (axis === 1 ? -1 : 1) < 0)
        faces = faces.map(([a, b, c]) => [a, c, b]);
      triangles += faces.length;
      if (triangles > 100000) fail(line, 'OBJ exceeds 100k triangles.');
      if (!current) {
        if (parts.length >= 250) fail(line, 'OBJ exceeds 250 parts.');
        current = {
          name,
          material,
          positions: [],
          normals: [],
          uvs: [],
          indices: [],
        };
        parts.push(current);
      }
      if (
        current.positions.length &&
        Boolean(current.uvs.length) !== Boolean(corners[0].uv)
      )
        fail(line, 'Mixed UV presence within a part.');
      for (const face of faces)
        for (const cornerIndex of face) {
          const c = corners[cornerIndex];
          current.indices.push(current.positions.length / 3);
          current.positions.push(...c.position);
          current.normals.push(...(c.normal ?? normal));
          if (c.uv) current.uvs.push(...c.uv);
        }
    } else fail(line, `Unsupported OBJ directive: ${kind}.`);
    if (vertices.length + normals.length + uvs.length > 900000)
      fail(line, 'OBJ attribute budget exceeded.');
  }
  if (!parts.length) fail(0, 'OBJ has no polygon geometry.');
  return {
    parts,
    libraries: [...new Set(libraries)],
    triangles,
    generatedNormals,
  };
}
