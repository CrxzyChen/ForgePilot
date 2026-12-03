/** Original mathematical one-joint triangle; no external asset/licensing dependency. */
export function animationPlayerGlb() {
  const values: number[] = [];
  const views: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const add = (
    type: string,
    width: number,
    data: number[],
    bounds?: { min: number[]; max: number[] },
  ) => {
    const index = accessors.length;
    views.push({
      buffer: 0,
      byteOffset: values.length * 4,
      byteLength: data.length * 4,
    });
    values.push(...data);
    accessors.push({
      bufferView: index,
      componentType: 5126,
      count: data.length / width,
      type,
      ...bounds,
    });
    return index;
  };
  const position = add('VEC3', 3, [0, 0, 0, 0.6, 0, 0, 0, 1, 0], {
    min: [0, 0, 0],
    max: [0.6, 1, 0],
  });
  const weights = add('VEC4', 4, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const inverse = add(
    'MAT4',
    16,
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  );
  const times = add('SCALAR', 1, [0, 1], { min: [0], max: [1] });
  const translation = add('VEC3', 3, [0, 0, 0, 1, 0.5, 0]);
  const joints = accessors.length;
  views.push({ buffer: 0, byteOffset: values.length * 4, byteLength: 12 });
  accessors.push({
    bufferView: joints,
    componentType: 5121,
    count: 3,
    type: 'VEC4',
  });
  const binary = Buffer.alloc(values.length * 4 + 12);
  values.forEach((v, i) => binary.writeFloatLE(v, i * 4));
  const document = {
    asset: {
      version: '2.0',
      generator: 'ForgePilot original analytic player fixture',
    },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: 'Joint' }, { name: 'Triangle', mesh: 0, skin: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: position,
              JOINTS_0: joints,
              WEIGHTS_0: weights,
            },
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
    skins: [{ joints: [0], inverseBindMatrices: inverse }],
    animations: [
      {
        name: 'Move',
        samplers: [
          { input: times, output: translation, interpolation: 'LINEAR' },
        ],
        channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
      },
    ],
    buffers: [{ byteLength: binary.length }],
    bufferViews: views,
    accessors,
  };
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const output = Buffer.alloc(28 + padded.length + binary.length);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(padded.length, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(output, 20);
  output.writeUInt32LE(binary.length, 20 + padded.length);
  output.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(output, 28 + padded.length);
  return output;
}
