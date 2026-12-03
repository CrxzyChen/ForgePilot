/** Original continuous sleeve: shared rings, two bones, deterministic 90-degree elbow bend. */
export function animationElbowGlb() {
  const chunks: Buffer[] = [],
    bufferViews: object[] = [],
    accessors: object[] = [];
  let offset = 0;
  const add = (
    type: string,
    width: number,
    values: number[],
    integer = false,
  ) => {
    const stride = integer ? 2 : 4;
    const bytes = Buffer.alloc(Math.ceil((values.length * stride) / 4) * 4);
    values.forEach((v, i) =>
      integer ? bytes.writeUInt16LE(v, i * 2) : bytes.writeFloatLE(v, i * 4),
    );
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: values.length * stride,
    });
    offset += bytes.length;
    chunks.push(bytes);
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: integer ? 5123 : 5126,
      count: values.length / width,
      type,
    });
    return accessors.length - 1;
  };
  const positions: number[] = [],
    joints: number[] = [],
    weights: number[] = [],
    indices: number[] = [];
  const rings = 17,
    sides = 12;
  for (let ring = 0; ring < rings; ring++) {
    const y = ring / 8;
    const upper = Math.max(0, Math.min(1, (y - 0.7) / 0.6));
    for (let side = 0; side < sides; side++) {
      const angle = (side * Math.PI * 2) / sides;
      positions.push(0.18 * Math.cos(angle), y, 0.18 * Math.sin(angle));
      joints.push(0, 1, 0, 0);
      weights.push(1 - upper, upper, 0, 0);
      if (ring < rings - 1) {
        const a = ring * sides + side,
          b = ring * sides + ((side + 1) % sides);
        indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }
  const position = add('VEC3', 3, positions),
    joint = add('VEC4', 4, joints, true),
    weight = add('VEC4', 4, weights),
    index = add('SCALAR', 1, indices, true);
  Object.assign(accessors[position], {
    min: [-0.18, 0, -0.18],
    max: [0.18, 2, 0.18],
  });
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inverse = [...identity];
  inverse[13] = -1;
  const binds = add('MAT4', 16, [...identity, ...inverse]);
  const times = add('SCALAR', 1, [0, 0.5, 1]);
  Object.assign(accessors[times], { min: [0], max: [1] });
  const rotation = add('VEC4', 4, [
    0,
    0,
    0,
    1,
    0,
    0,
    Math.SQRT1_2,
    Math.SQRT1_2,
    0,
    0,
    0,
    1,
  ]);
  const document = {
    asset: {
      version: '2.0',
      generator: 'ForgePilot original continuous elbow fixture',
    },
    scene: 0,
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: 'UpperArm', children: [1] },
      { name: 'Forearm', translation: [0, 1, 0] },
      { name: 'ContinuousSleeve', mesh: 0, skin: 0 },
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
          baseColorFactor: [0.2, 0.7, 0.9, 1],
          metallicFactor: 0,
          roughnessFactor: 1,
        },
      },
    ],
    skins: [{ joints: [0, 1], skeleton: 0, inverseBindMatrices: binds }],
    animations: [
      {
        name: 'ElbowBend',
        samplers: [{ input: times, output: rotation, interpolation: 'LINEAR' }],
        channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }],
      },
    ],
    buffers: [{ byteLength: offset }],
    bufferViews,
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
