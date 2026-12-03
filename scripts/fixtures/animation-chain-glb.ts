/** Original analytic continuous strip: two joints, inverse bind offset and blended weights.
 * No external assets; deterministic coordinates and closed-form deformation oracle. */
export function animationChainGlb(solid = false, normalPng?: Uint8Array) {
  const buffers: Buffer[] = [],
    views: Record<string, unknown>[] = [],
    accessors: Record<string, unknown>[] = [];
  let offset = 0;
  const add = (
    type: string,
    width: number,
    values: number[],
    componentType = 5126,
  ) => {
    const size = componentType === 5121 ? 1 : componentType === 5123 ? 2 : 4;
    const bytes = Buffer.alloc(Math.ceil((values.length * size) / 4) * 4);
    values.forEach((v, i) => {
      if (size === 1) bytes.writeUInt8(v, i);
      else if (size === 2) bytes.writeUInt16LE(v, i * 2);
      else bytes.writeFloatLE(v, i * 4);
    });
    const index = accessors.length;
    views.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: values.length * size,
    });
    offset += bytes.length;
    buffers.push(bytes);
    accessors.push({
      bufferView: index,
      componentType,
      count: values.length / width,
      type,
    });
    return index;
  };
  const rows = [0, 0.75, 1, 1.25, 2],
    positions: number[] = [],
    weights: number[] = [],
    joints: number[] = [],
    uvs: number[] = [],
    normals: number[] = [];
  const ring = solid
    ? [
        [-0.2, 0.15],
        [0.2, 0.15],
        [0.2, -0.15],
        [-0.2, -0.15],
      ]
    : [
        [-0.2, 0],
        [0.2, 0],
      ];
  for (const y of rows)
    for (const [x, z] of ring) {
      positions.push(x, y, z);
      const w = Math.max(0, Math.min(1, (y - 0.75) / 0.5));
      weights.push(1 - w, w, 0, 0);
      joints.push(0, 1, 0, 0);
      uvs.push((x + 0.2) / 0.4, y / 2);
      normals.push(...(solid ? [x / 0.25, 0, z / 0.25] : [0, 0, 1]));
    }
  const indices: number[] = [];
  for (let row = 0; row < rows.length - 1; row++) {
    const a = row * ring.length;
    if (solid)
      for (let side = 0; side < 4; side++) {
        const b = a + side,
          c = a + ((side + 1) % 4);
        indices.push(b, c, b + 4, c, c + 4, b + 4);
      }
    else indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  if (solid) indices.push(0, 2, 1, 0, 3, 2, 16, 17, 18, 16, 18, 19);
  const position = add('VEC3', 3, positions),
    normal = add('VEC3', 3, normals),
    uv = add('VEC2', 2, uvs),
    joint = add('VEC4', 4, joints, 5121),
    weight = add('VEC4', 4, weights),
    index = add('SCALAR', 1, indices, 5123);
  const inverse = add(
    'MAT4',
    16,
    [
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0,
      0, 1, 0, 0, -1, 0, 1,
    ],
  );
  Object.assign(accessors[position], {
    min: [-0.2, 0, solid ? -0.15 : 0],
    max: [0.2, 2, solid ? 0.15 : 0],
  });
  const times = add('SCALAR', 1, [0, 1]);
  Object.assign(accessors[times], { min: [0], max: [1] });
  const translation = add('VEC3', 3, [0, 0, 0, 1, 0.5, 0]);
  const rotation = add('VEC4', 4, [0, 0, 0, 1, 0, 0, -0.5, Math.sqrt(3) / 2]);
  const scale = add('VEC3', 3, [1, 1, 1, 1.2, 0.8, 1]);
  const imageView = views.length;
  if (normalPng) {
    const padded = Buffer.alloc(Math.ceil(normalPng.length / 4) * 4);
    padded.set(normalPng);
    views.push({ buffer: 0, byteOffset: offset, byteLength: normalPng.length });
    buffers.push(padded);
    offset += padded.length;
  }
  const document = {
    ...(normalPng
      ? {
          images: [{ bufferView: imageView, mimeType: 'image/png' }],
          textures: [{ source: 0 }],
        }
      : {}),
    asset: {
      version: '2.0',
      generator: 'ForgePilot original analytic two-joint strip',
    },
    scene: 0,
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: 'Root', children: [1] },
      { name: 'Elbow', translation: [0, 1, 0] },
      { name: 'ContinuousStrip', mesh: 0, skin: 0 },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: position,
              NORMAL: normal,
              TEXCOORD_0: uv,
              JOINTS_0: joint,
              WEIGHTS_0: weight,
            },
            indices: index,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        doubleSided: true,
        ...(normalPng ? { normalTexture: { index: 0, scale: 1 } } : {}),
        pbrMetallicRoughness: {
          baseColorFactor: [0.2, 0.7, 0.9, 1],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
      },
    ],
    skins: [{ joints: [0, 1], skeleton: 0, inverseBindMatrices: inverse }],
    animations: [
      {
        name: 'BendAndTranslate',
        samplers: [
          { input: times, output: translation, interpolation: 'LINEAR' },
          { input: times, output: rotation, interpolation: 'LINEAR' },
          { input: times, output: scale, interpolation: 'LINEAR' },
        ],
        channels: [
          { sampler: 0, target: { node: 0, path: 'translation' } },
          { sampler: 1, target: { node: 1, path: 'rotation' } },
          { sampler: 2, target: { node: 1, path: 'scale' } },
        ],
      },
    ],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const binary = Buffer.concat(buffers),
    out = Buffer.alloc(28 + padded.length + binary.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(padded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(out, 20);
  out.writeUInt32LE(binary.length, 20 + padded.length);
  out.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(out, 28 + padded.length);
  return out;
}
export function animationChainPoint(x: number, y: number, tick: number) {
  const t = tick / 60,
    w = Math.max(0, Math.min(1, (y - 0.75) / 0.5));
  const angle = (-Math.PI / 3) * t,
    sx = 1 + 0.2 * t,
    sy = 1 - 0.2 * t;
  const px = x * sx,
    py = (y - 1) * sy;
  return [
    (1 - w) * x + w * (Math.cos(angle) * px - Math.sin(angle) * py) + t,
    (1 - w) * y + w * (1 + Math.sin(angle) * px + Math.cos(angle) * py) + t / 2,
    0,
  ];
}
