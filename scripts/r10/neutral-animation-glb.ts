/** Original analytic skinned grid: constant topology and motion across material counts. */
export function neutralAnimationGlb(materialCount: number): Buffer {
  if (![1, 4, 8].includes(materialCount))
    throw Error('Expected 1/4/8 materials');
  const chunks: Buffer[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let byteLength = 0;
  function add(type: string, width: number, values: number[], byte = false) {
    const content = Buffer.alloc(values.length * (byte ? 1 : 4));
    values.forEach((value, i) =>
      byte ? content.writeUInt8(value, i) : content.writeFloatLE(value, i * 4),
    );
    const index = accessors.length;
    views.push({
      buffer: 0,
      byteOffset: byteLength,
      byteLength: content.length,
    });
    chunks.push(content);
    byteLength += content.length;
    const bounds =
      type === 'SCALAR' || type === 'VEC3'
        ? {
            min: Array.from({ length: width }, (_, axis) =>
              Math.min(...values.filter((_, i) => i % width === axis)),
            ),
            max: Array.from({ length: width }, (_, axis) =>
              Math.max(...values.filter((_, i) => i % width === axis)),
            ),
          }
        : {};
    accessors.push({
      bufferView: index,
      componentType: byte ? 5121 : 5126,
      count: values.length / width,
      type,
      ...bounds,
    });
    return index;
  }
  const primitives = [];
  for (let material = 0; material < materialCount; material++) {
    const positions: number[] = [],
      normals: number[] = [],
      weights: number[] = [],
      joints: number[] = [];
    for (let row = 0; row < 16; row++)
      for (let col = 0; col < 16; col++) {
        if (col % materialCount !== material) continue;
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ]) {
          positions.push((col + dx) / 8 - 1, (row + dy) / 8 - 1, 0);
          normals.push(0, 0, 1);
          weights.push(1, 0, 0, 0);
          joints.push(col, 0, 0, 0);
        }
      }
    primitives.push({
      material,
      attributes: {
        POSITION: add('VEC3', 3, positions),
        NORMAL: add('VEC3', 3, normals),
        WEIGHTS_0: add('VEC4', 4, weights),
        JOINTS_0: add('VEC4', 4, joints, true),
      },
    });
  }
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inverse = add(
    'MAT4',
    16,
    Array.from({ length: 16 }, () => identity).flat(),
  );
  const time = add('SCALAR', 1, [0, 1]);
  const samplers = Array.from({ length: 16 }, (_, joint) => ({
    input: time,
    output: add('VEC3', 3, [0, 0, 0, 0, (0.15 * (joint + 1)) / 16, 0]),
    interpolation: 'LINEAR',
  }));
  const document = {
    asset: { version: '2.0', generator: 'ForgePilot R10 neutral grid v1' },
    scene: 0,
    scenes: [{ nodes: Array.from({ length: 17 }, (_, i) => i) }],
    nodes: [
      ...Array.from({ length: 16 }, (_, i) => ({ name: `Joint${i}` })),
      { name: 'Grid', mesh: 0, skin: 0 },
    ],
    meshes: [{ primitives }],
    materials: Array.from({ length: materialCount }, (_, i) => ({
      name: `Material${i}`,
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: [0.2, 0.5 + i * 0.04, 0.8, 1],
        metallicFactor: 0,
        roughnessFactor: 1,
      },
    })),
    skins: [
      {
        joints: Array.from({ length: 16 }, (_, i) => i),
        inverseBindMatrices: inverse,
      },
    ],
    animations: [
      {
        name: 'Wave',
        samplers,
        channels: samplers.map((_, i) => ({
          sampler: i,
          target: { node: i, path: 'translation' },
        })),
      },
    ],
    buffers: [{ byteLength }],
    bufferViews: views,
    accessors,
  };
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const output = Buffer.alloc(28 + padded.length + byteLength);
  output.writeUInt32LE(0x46546c67, 0);
  output.writeUInt32LE(2, 4);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(padded.length, 12);
  output.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(output, 20);
  output.writeUInt32LE(byteLength, 20 + padded.length);
  output.writeUInt32LE(0x004e4942, 24 + padded.length);
  Buffer.concat(chunks).copy(output, 28 + padded.length);
  return output;
}
