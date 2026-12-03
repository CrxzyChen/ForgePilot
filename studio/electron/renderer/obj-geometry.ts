export const OBJ_LIMITS = {
  sourceBytes: 8 * 1024 * 1024,
  records: 262144,
  vertices: 1048575,
} as const;
export function parseObj(source: string): Float32Array {
  if (source.length > OBJ_LIMITS.sourceBytes)
    throw Error('OBJ source budget exceeded');
  const positions: number[][] = [];
  const normals: number[][] = [];
  const output: number[] = [];
  const vertex = (reference: string) => {
    const parts = reference.split('/');
    const [positionIndex, , normalIndex] = parts.map(Number);
    const resolve = (index: number, count: number) => {
      if (!Number.isSafeInteger(index) || index === 0)
        throw Error('Invalid OBJ index');
      const resolved = index < 0 ? count + index : index - 1;
      if (resolved < 0 || resolved >= count)
        throw Error('OBJ index out of range');
      return resolved;
    };
    const position = positions[resolve(positionIndex, positions.length)];
    const normal =
      parts[2] !== undefined && parts[2] !== ''
        ? normals[resolve(normalIndex, normals.length)]
        : undefined;
    return { position, normal };
  };
  const vector = (text: string) => {
    const v = text.trim().split(/\s+/u).map(Number);
    if (v.length < 3 || v.some((n) => !Number.isFinite(Math.fround(n))))
      throw Error('Invalid OBJ vector');
    return v.slice(0, 3);
  };
  for (const raw of source.split(/\r?\n/u)) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      if (positions.length >= OBJ_LIMITS.records)
        throw Error('OBJ position budget exceeded');
      positions.push(vector(line.slice(2)));
    }
    if (line.startsWith('vn ')) {
      if (normals.length >= OBJ_LIMITS.records)
        throw Error('OBJ normal budget exceeded');
      normals.push(vector(line.slice(3)));
    }
    if (!line.startsWith('f ')) continue;
    const face = line.slice(2).trim().split(/\s+/u);
    if (
      output.length / 6 + Math.max(0, face.length - 2) * 3 >
      OBJ_LIMITS.vertices
    )
      throw Error('OBJ expanded vertex budget exceeded');
    for (let index = 1; index + 1 < face.length; index += 1) {
      const triangle = [
        vertex(face[0]),
        vertex(face[index]),
        vertex(face[index + 1]),
      ];
      const [a, b, c] = triangle.map((entry) => entry.position);
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const cross = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const length = Math.hypot(...cross);
      const faceNormal = length
        ? cross.map((value) => value / length)
        : [0, 1, 0];
      for (const entry of triangle)
        output.push(...entry.position, ...(entry.normal ?? faceNormal));
    }
  }
  if (!output.length)
    throw new Error('Imported OBJ has no triangulatable faces');
  return new Float32Array(output);
}
