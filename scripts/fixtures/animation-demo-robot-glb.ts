/** Original deterministic robot for R8: independent lower/upper clips, no external assets. */
export function animationDemoRobotGlb() {
  const chunks: Buffer[] = [],
    bufferViews: object[] = [],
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
    const view = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: values.length * size,
    });
    offset += bytes.length;
    chunks.push(bytes);
    accessors.push({
      bufferView: view,
      componentType,
      type,
      count: values.length / width,
    });
    return accessors.length - 1;
  };
  const positions: number[] = [],
    joints: number[] = [],
    weights: number[] = [],
    indices: number[] = [];
  const box = (
    cx: number,
    cy: number,
    cz: number,
    x: number,
    y: number,
    z: number,
    bone: number,
  ) => {
    const base = positions.length / 3;
    for (const [dx, dy, dz] of [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ]) {
      positions.push(cx + (dx * x) / 2, cy + (dy * y) / 2, cz + (dz * z) / 2);
      joints.push(bone, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
    for (const i of [
      0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0,
      4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
    ])
      indices.push(base + i);
  };
  box(0, 1.3, 0, 0.7, 0.6, 0.35, 1);
  box(0, 1.9, 0, 0.4, 0.4, 0.4, 2);
  box(-0.58, 1.13, 0, 0.22, 0.65, 0.25, 3);
  box(0.58, 1.13, 0, 0.22, 0.65, 0.25, 4);
  box(-0.22, 0.53, 0, 0.27, 0.9, 0.3, 5);
  box(0.22, 0.53, 0, 0.27, 0.9, 0.3, 6);
  const position = add('VEC3', 3, positions),
    joint = add('VEC4', 4, joints, 5121),
    weight = add('VEC4', 4, weights),
    index = add('SCALAR', 1, indices, 5123);
  Object.assign(accessors[position], {
    min: [-0.69, 0.08, -0.2],
    max: [0.69, 2.1, 0.2],
  });
  const origins = [
    [0, 0, 0],
    [0, 1, 0],
    [0, 1.9, 0],
    [-0.58, 1.45, 0],
    [0.58, 1.45, 0],
    [-0.22, 1, 0],
    [0.22, 1, 0],
  ];
  const inverse = add(
    'MAT4',
    16,
    origins.flatMap(([x, y, z]) => [
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      -x,
      -y,
      -z,
      1,
    ]),
  );
  const times = add('SCALAR', 1, [0, 0.25, 0.5, 0.75, 1]);
  Object.assign(accessors[times], { min: [0], max: [1] });
  const rotate = (angles: number[]) =>
    add(
      'VEC4',
      4,
      angles.flatMap((degrees) => [
        0,
        0,
        Math.sin((degrees * Math.PI) / 360),
        Math.cos((degrees * Math.PI) / 360),
      ]),
    );
  const left = rotate([0, 22, 0, -22, 0]),
    right = rotate([0, -22, 0, 22, 0]),
    aim = rotate([0, 35, 70, 35, 0]);
  const document = {
    asset: {
      version: '2.0',
      generator: 'ForgePilot original R8 robot, procedural source included',
    },
    scene: 0,
    scenes: [{ nodes: [0, 7] }],
    nodes: [
      { name: 'Root', children: [1, 5, 6] },
      { name: 'Torso', translation: [0, 1, 0], children: [2, 3, 4] },
      { name: 'Head', translation: [0, 0.9, 0] },
      { name: 'LeftArm', translation: [-0.58, 0.45, 0] },
      { name: 'RightArm', translation: [0.58, 0.45, 0] },
      { name: 'LeftLeg', translation: [-0.22, 1, 0] },
      { name: 'RightLeg', translation: [0.22, 1, 0] },
      { name: 'DemoRobot', mesh: 0, skin: 0 },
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
    skins: [
      {
        joints: [0, 1, 2, 3, 4, 5, 6],
        skeleton: 0,
        inverseBindMatrices: inverse,
      },
    ],
    animations: [
      {
        name: 'LowerWalk',
        samplers: [
          { input: times, output: left, interpolation: 'LINEAR' },
          { input: times, output: right, interpolation: 'LINEAR' },
        ],
        channels: [
          { sampler: 0, target: { node: 5, path: 'rotation' } },
          { sampler: 1, target: { node: 6, path: 'rotation' } },
        ],
      },
      {
        name: 'UpperAim',
        samplers: [{ input: times, output: aim, interpolation: 'LINEAR' }],
        channels: [{ sampler: 0, target: { node: 4, path: 'rotation' } }],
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
