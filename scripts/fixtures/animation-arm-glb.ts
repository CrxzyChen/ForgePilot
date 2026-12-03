/** Original procedural R8 mechanical arm; metres, three semantic joints, no external assets. */
export function animationArmGlb() {
  const chunks: Buffer[] = [],
    views: object[] = [],
    accessors: Record<string, unknown>[] = [];
  let offset = 0;
  const add = (
    type: string,
    width: number,
    values: number[],
    integer = false,
  ) => {
    const stride = integer ? 2 : 4,
      bytes = Buffer.alloc(Math.ceil((values.length * stride) / 4) * 4);
    values.forEach((v, i) =>
      integer ? bytes.writeUInt16LE(v, i * 2) : bytes.writeFloatLE(v, i * 4),
    );
    views.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: values.length * stride,
    });
    offset += bytes.length;
    chunks.push(bytes);
    accessors.push({
      bufferView: views.length - 1,
      componentType: integer ? 5123 : 5126,
      count: values.length / width,
      type,
    });
    return accessors.length - 1;
  };
  const p: number[] = [],
    j: number[] = [],
    w: number[] = [],
    indices: number[] = [];
  const box = (center: number[], size: number[], bone: number) => {
    const base = p.length / 3;
    for (const v of [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ]) {
      p.push(...v.map((n, i) => center[i] + (n * size[i]) / 2));
      j.push(bone, 0, 0, 0);
      w.push(1, 0, 0, 0);
    }
    indices.push(
      ...[
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2,
        0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
      ].map((i) => base + i),
    );
  };
  box([0, 0.5, 0], [0.22, 0.94, 0.24], 0);
  box([0, 1.5, 0], [0.18, 0.94, 0.2], 1);
  box([0, 0, 0], [0.36, 0.22, 0.38], 0);
  box([0, 1, 0], [0.3, 0.24, 0.32], 1);
  box([0, 2, 0], [0.28, 0.18, 0.3], 2);
  box([-0.16, 2.15, 0], [0.08, 0.3, 0.2], 2);
  box([0.16, 2.15, 0], [0.08, 0.3, 0.2], 2);
  const position = add('VEC3', 3, p),
    joint = add('VEC4', 4, j, true),
    weight = add('VEC4', 4, w),
    index = add('SCALAR', 1, indices, true);
  Object.assign(accessors[position], {
    min: [-0.2, -0.11, -0.19],
    max: [0.2, 2.3, 0.19],
  });
  const inverse = add(
    'MAT4',
    16,
    [0, 1, 2].flatMap((y) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -y, 0, 1]),
  );
  const times = add('SCALAR', 1, [0, 1]),
    rotation = add('VEC4', 4, [0, 0, 0, 1, 0, 0, 0, 1]);
  Object.assign(accessors[times], { min: [0], max: [1] });
  const document = {
    asset: {
      version: '2.0',
      generator: 'ForgePilot original procedural mechanical arm',
    },
    scene: 0,
    scenes: [{ nodes: [0, 3] }],
    nodes: [
      { name: 'Shoulder', children: [1] },
      { name: 'Elbow', translation: [0, 1, 0], children: [2] },
      { name: 'Tool', translation: [0, 1, 0] },
      { name: 'MechanicalArm', mesh: 0, skin: 0 },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: position,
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
        pbrMetallicRoughness: {
          baseColorFactor: [0.9, 0.55, 0.12, 1],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
      },
    ],
    skins: [{ joints: [0, 1, 2], skeleton: 0, inverseBindMatrices: inverse }],
    animations: [
      {
        name: 'ArmRest',
        samplers: [{ input: times, output: rotation, interpolation: 'LINEAR' }],
        channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }],
      },
    ],
    buffers: [{ byteLength: offset }],
    bufferViews: views,
    accessors,
  };
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const binary = Buffer.concat(chunks),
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
