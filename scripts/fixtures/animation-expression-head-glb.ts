import { deflateSync } from 'node:zlib';
type V = [number, number, number];
type Surface = {
  color: number;
  point: (u: number, v: number, target: number) => V;
};
const normalize = (v: V): V => {
  const n = Math.hypot(...v);
  return n < 1e-30 ? [0, 1, 0] : (v.map((x) => x / n) as V);
};
/** Original parameterized expression bust. No scanned, downloaded, or generated-image assets. */
export function animationExpressionHeadGlb(
  detail: 'acceptance' | 'dense' = 'acceptance',
) {
  const surfaces: Surface[] = [];
  const sphere = (
    color: number,
    center: V,
    radius: V,
    deform?: (p: V, target: number) => V,
  ) => {
    surfaces.push({
      color,
      point(u, v, target) {
        const p = [
          center[0] + radius[0] * Math.sin(v) * Math.cos(u),
          center[1] + radius[1] * Math.cos(v),
          center[2] + radius[2] * Math.sin(v) * Math.sin(u),
        ] as V;
        return deform ? deform(p, target) : p;
      },
    });
  };
  // Head/jaw are continuously deformed, not translated as detached components.
  sphere(0, [0, 0, 0], [0.82, 1.05, 0.7], (p, t) => [
    p[0],
    p[1] - (t === 3 ? 0.15 * Math.max(0, -p[1]) : 0),
    p[2],
  ]);
  sphere(0, [0, -0.98, -0.04], [0.3, 0.38, 0.3]);
  for (const sign of [-1, 1]) {
    sphere(0, [sign * 0.8, -0.03, -0.02], [0.15, 0.28, 0.15]);
    for (const [color, radius, z] of [
      [1, [0.22, 0.13, 0.055], 0.685],
      [2, [0.075, 0.095, 0.025], 0.737],
    ] as [number, V, number][]) {
      sphere(color, [sign * 0.31, 0.25, z], radius, (p, t) => [
        p[0],
        0.25 + (p[1] - 0.25) * (t === 1 ? 0.07 : 1),
        p[2],
      ]);
    }
    sphere(2, [sign * 0.31, 0.445, 0.635], [0.245, 0.034, 0.035], (p, t) => [
      p[0],
      p[1] + (t === 2 ? 0.045 : 0),
      p[2],
    ]);
  }
  sphere(0, [0, -0.02, 0.665], [0.12, 0.17, 0.18]);
  const mouth = (u: number, target: number) => {
    const width = target === 2 ? 0.46 : 0.35;
    const height = target === 3 ? 0.19 : 0.037;
    return [
      width * Math.cos(u),
      -0.36 +
        height * Math.sin(u) +
        (target === 2 ? 0.15 * Math.cos(u) ** 2 : 0) -
        (target === 3 ? 0.065 : 0),
    ] as const;
  };
  const faceDepth = (x: number, y: number, t: number) =>
    0.7 *
    Math.sqrt(
      Math.max(
        0.05,
        1 - (x / 0.82) ** 2 - (y / (1.05 * (t === 3 && y < 0 ? 1.15 : 1))) ** 2,
      ),
    );
  // Lip ring and dark mouth surface are deformable surfaces with matching boundaries.
  surfaces.push({
    color: 3,
    point(u, v, t) {
      const [x, y] = mouth(u, t);
      return [
        x + 0.032 * Math.cos(v) * Math.cos(u),
        y + 0.032 * Math.cos(v) * Math.sin(u),
        faceDepth(x, y, t) + 0.025 + 0.028 * Math.sin(v),
      ];
    },
  });
  sphere(2, [0, -0.36, 0.643], [0.345, 0.035, 0.018], (p, t) => {
    const x = p[0] * (t === 2 ? 0.46 / 0.35 : 1);
    const y =
      -0.36 +
      (p[1] + 0.36) * (t === 3 ? 0.19 / 0.037 : 1) +
      (t === 2 ? 0.15 * (x / 0.46) ** 2 : 0) -
      (t === 3 ? 0.065 : 0);
    return [x, y, faceDepth(x, y, t) + 0.008 + (p[2] - 0.643)];
  });
  const positions: number[][] = [[], [], [], []],
    normals: number[][] = [[], [], [], []],
    tangents: number[][] = [[], [], [], []],
    uvs: number[] = [],
    indices: number[] = [];
  // Allocate detail to the head silhouette; small facial surfaces need fewer rings.
  for (const [surfaceIndex, surface] of surfaces.entries()) {
    const segments = detail === 'dense' ? 40 : surfaceIndex === 0 ? 24 : 12;
    const rings = detail === 'dense' ? 24 : surfaceIndex === 0 ? 16 : 8;
    const start = positions[0].length / 3;
    const torus = surface.color === 3;
    for (let j = 0; j <= rings; j++)
      for (let i = 0; i <= segments; i++) {
        const u = (i / segments) * Math.PI * 2,
          v = (j / rings) * Math.PI * (torus ? 2 : 1);
        for (let t = 0; t < 4; t++) {
          const p = surface.point(u, v, t);
          const vv = torus
            ? v
            : Math.max(0.0001, Math.min(Math.PI - 0.0001, v));
          const a = surface.point(u + 0.00001, vv, t),
            b = surface.point(u - 0.00001, vv, t);
          const c = surface.point(u, vv + 0.00001, t),
            d = surface.point(u, vv - 0.00001, t);
          const du = a.map((x, k) => x - b[k]),
            dv = c.map((x, k) => x - d[k]);
          const n = normalize([
            du[1] * dv[2] - du[2] * dv[1],
            du[2] * dv[0] - du[0] * dv[2],
            du[0] * dv[1] - du[1] * dv[0],
          ]);
          positions[t].push(...p);
          normals[t].push(...n);
          tangents[t].push(...normalize(du as V));
        }
        uvs.push((surface.color + 0.5) / 4, 0.5);
      }
    for (let j = 0; j < rings; j++)
      for (let i = 0; i < segments; i++) {
        const a = start + j * (segments + 1) + i,
          b = a + 1,
          c = a + segments + 1,
          d = c + 1;
        if (torus || j > 0) indices.push(a, b, c);
        if (torus || j < rings - 1) indices.push(b, d, c);
      }
  }
  // UV-sphere poles leave seam duplicates unused; omit them from authored inventory.
  const used = [...new Set(indices)].sort((a, b) => a - b);
  const remap = new Map(used.map((id, index) => [id, index]));
  for (const frames of [positions, normals, tangents])
    for (let t = 0; t < 4; t++)
      frames[t] = used.flatMap((id) => frames[t].slice(id * 3, id * 3 + 3));
  const compactUvs = used.flatMap((id) => uvs.slice(id * 2, id * 2 + 2));
  for (let i = 0; i < indices.length; i++) indices[i] = remap.get(indices[i])!;
  const chunks: Buffer[] = [],
    views: object[] = [],
    accessors: object[] = [];
  let offset = 0;
  const bytesView = (bytes: Buffer) => {
    const view = views.length;
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    bytes.copy(padded);
    chunks.push(padded);
    offset += padded.length;
    return view;
  };
  const add = (
    type: string,
    width: number,
    values: number[],
    integer = false,
  ) => {
    const bytes = Buffer.alloc(values.length * 4);
    values.forEach((v, i) =>
      integer ? bytes.writeUInt32LE(v, i * 4) : bytes.writeFloatLE(v, i * 4),
    );
    const accessor = accessors.length;
    accessors.push({
      bufferView: bytesView(bytes),
      componentType: integer ? 5125 : 5126,
      type,
      count: values.length / width,
      min: Array.from({ length: width }, (_, k) =>
        values.reduce(
          (n, v, i) => (i % width === k ? Math.min(n, Math.fround(v)) : n),
          Infinity,
        ),
      ),
      max: Array.from({ length: width }, (_, k) =>
        values.reduce(
          (n, v, i) => (i % width === k ? Math.max(n, Math.fround(v)) : n),
          -Infinity,
        ),
      ),
    });
    return accessor;
  };
  const attributes = {
    POSITION: add('VEC3', 3, positions[0]),
    NORMAL: add('VEC3', 3, normals[0]),
    TANGENT: add(
      'VEC4',
      4,
      Array.from({ length: tangents[0].length / 3 }, (_, i) => [
        ...tangents[0].slice(i * 3, i * 3 + 3),
        1,
      ]).flat(),
    ),
    TEXCOORD_0: add('VEC2', 2, compactUvs),
  };
  const targets = [1, 2, 3].map((t) => ({
    TANGENT: add(
      'VEC3',
      3,
      tangents[t].map((v, i) => v - tangents[0][i]),
    ),
    POSITION: add(
      'VEC3',
      3,
      positions[t].map((v, i) => v - positions[0][i]),
    ),
    NORMAL: add(
      'VEC3',
      3,
      normals[t].map((v, i) => v - normals[0][i]),
    ),
  }));
  const index = add('SCALAR', 1, indices, true),
    time = add('SCALAR', 1, [0, 0.5, 1]);
  const animations = ['Blink', 'Smile', 'Jaw open'].map((name, t) => ({
    name,
    samplers: [
      {
        input: time,
        output: add('SCALAR', 1, [
          0,
          0,
          0,
          ...[0, 1, 2].map((k) => Number(k === t)),
          0,
          0,
          0,
        ]),
        interpolation: 'LINEAR',
      },
    ],
    channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }],
  }));
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const b of bytes) {
      c ^= b;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (name: string, bytes: Buffer) => {
    const tag = Buffer.from(name);
    const out = Buffer.alloc(bytes.length + 12);
    out.writeUInt32BE(bytes.length);
    tag.copy(out, 4);
    bytes.copy(out, 8);
    out.writeUInt32BE(crc(Buffer.concat([tag, bytes])), bytes.length + 8);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(4);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 6;
  const palette = Buffer.from([
    0, 214, 153, 111, 255, 244, 238, 222, 255, 25, 29, 38, 255, 164, 69, 64,
    255,
  ]);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(palette)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const imageView = bytesView(png),
    binary = Buffer.concat(chunks);
  const document = {
    asset: {
      version: '2.0',
      generator: 'ForgePilot original parametric expression head',
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Expression Head', mesh: 0 }],
    meshes: [
      {
        weights: [0, 0, 0],
        extras: { targetNames: ['Blink', 'Smile', 'Jaw open'] },
        primitives: [{ attributes, indices: index, material: 0, targets }],
      },
    ],
    materials: [
      {
        name: 'Original four-color palette',
        pbrMetallicRoughness: {
          baseColorFactor: [1, 1, 1, 1],
          baseColorTexture: { index: 0 },
          metallicFactor: 0,
          roughnessFactor: 0.85,
        },
      },
    ],
    // Every surface samples a constant texel center; default filtering is sufficient.
    textures: [{ source: 0 }],
    images: [{ bufferView: imageView, mimeType: 'image/png' }],
    animations,
    buffers: [{ byteLength: binary.length }],
    bufferViews: views,
    accessors,
  };
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const glb = Buffer.alloc(28 + padded.length + binary.length);
  glb.writeUInt32LE(0x46546c67);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(padded.length, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(glb, 20);
  glb.writeUInt32LE(binary.length, 20 + padded.length);
  glb.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(glb, 28 + padded.length);
  return {
    bytes: glb,
    vertices: positions[0].length / 3,
    triangles: indices.length / 3,
    targets: ['Blink', 'Smile', 'Jaw open'],
  };
}
