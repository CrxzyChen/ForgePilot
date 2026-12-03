import { ModelDocumentError } from '../contracts/model-error.ts';

export type AnimationAccessorUsage =
  | 'time'
  | 'translation'
  | 'rotation'
  | 'scale'
  | 'joints'
  | 'weights'
  | 'morph-weight'
  | 'morph-delta'
  | 'inverseBindMatrices';

/** Internal glTF addressing only; import identity mapping must replace indices. */
export function readAnimationGltfAccessor(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  index: unknown,
  usage: AnimationAccessorUsage,
): { values: number[]; count: number; width: number } {
  const root =
    typeof index === 'number' && Number.isSafeInteger(index)
      ? `/accessors/${index}`
      : '/accessors';
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_GLTF_ACCESSOR_INVALID',
      path,
      message,
    );
  };
  const integer = (
    value: unknown,
    path: string,
    max = 128 * 1024 * 1024,
  ): number => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > max
    )
      return fail(path, 'Expected a bounded non-negative integer.');
    return value;
  };
  const object = (value: unknown, path: string): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail(path, 'Expected an object.');
    const result = value as Record<string, unknown>;
    if (result.extensions !== undefined)
      fail(
        `${path}/extensions`,
        'Accessor extensions require an explicit conversion.',
      );
    return result;
  };
  const entry = (table: unknown, at: unknown, path: string) => {
    if (!Array.isArray(table) || table.length > 4096)
      return fail(path, 'Missing or oversized table.');
    const position = integer(at, path, table.length - 1);
    return object(table[position], `${path}/${position}`);
  };
  const accessor = entry(document.accessors, index, '/accessors');
  const width =
    usage === 'time' || usage === 'morph-weight'
      ? 1
      : usage === 'inverseBindMatrices'
        ? 16
        : ['rotation', 'joints', 'weights'].includes(usage)
          ? 4
          : 3;
  const type = width === 1 ? 'SCALAR' : width === 16 ? 'MAT4' : `VEC${width}`;
  if (accessor.type !== type) fail(`${root}/type`, `Expected ${type}.`);
  const component = accessor.componentType;
  const normalized = accessor.normalized ?? false;
  if (typeof normalized !== 'boolean' || accessor.normalized === null)
    fail(`${root}/normalized`, 'Expected a boolean.');
  const unsigned = component === 5121 || component === 5123;
  const signed = component === 5120 || component === 5122;
  const valid =
    usage === 'joints'
      ? unsigned && !normalized
      : (component === 5126 && !normalized) ||
        (normalized &&
          ((usage === 'weights' && unsigned) ||
            (usage === 'rotation' && (unsigned || signed))));
  if (!valid)
    fail(
      `${root}/componentType`,
      'Unsupported component/normalization for this animation usage.',
    );
  const size =
    component === 5120 || component === 5121
      ? 1
      : component === 5122 || component === 5123
        ? 2
        : 4;
  const count = integer(
    accessor.count,
    `${root}/count`,
    usage === 'inverseBindMatrices' ? 16384 : 1000000,
  );
  if (!count) fail(`${root}/count`, 'Count must be positive.');
  const vertexAttribute =
    usage === 'joints' || usage === 'weights' || usage === 'morph-delta';
  // All products below are bounded before allocating or constructing a DataView.
  const readView = (
    viewIndex: unknown,
    localValue: unknown,
    rows: number,
    rowWidth: number,
    itemSize: number,
    path: string,
    vertex: boolean,
  ) => {
    const descriptor = entry(document.bufferViews, viewIndex, '/bufferViews');
    const bufferIndex = integer(descriptor.buffer, `${path}/buffer`, 255);
    const declared = entry(document.buffers, bufferIndex, '/buffers');
    const length = integer(
      declared.byteLength,
      `/buffers/${bufferIndex}/byteLength`,
    );
    const bytes = buffers[bufferIndex];
    if (
      !bytes ||
      bytes.byteLength < length ||
      bytes.byteLength > 128 * 1024 * 1024
    )
      fail(path, 'Missing or oversized buffer.');
    const offset = integer(
      descriptor.byteOffset === undefined ? 0 : descriptor.byteOffset,
      `${path}/byteOffset`,
    );
    const viewLength = integer(descriptor.byteLength, `${path}/byteLength`);
    const local = integer(
      localValue === undefined ? 0 : localValue,
      `${path}/accessorByteOffset`,
    );
    let stride = rowWidth * itemSize;
    if (descriptor.byteStride !== undefined) {
      if (!vertex)
        fail(
          `${path}/byteStride`,
          'Only vertex attributes may have byteStride.',
        );
      stride = integer(descriptor.byteStride, `${path}/byteStride`, 252);
      if (stride < 4 || stride % 4)
        fail(`${path}/byteStride`, 'Invalid vertex stride.');
    }
    if (
      descriptor.target !== undefined &&
      (!vertex || descriptor.target !== 34962)
    )
      fail(`${path}/target`, 'Buffer target conflicts with animation usage.');
    if (
      !viewLength ||
      offset + viewLength > length ||
      stride < rowWidth * itemSize ||
      local % itemSize ||
      (offset + local) % itemSize ||
      (vertex && (local % 4 || (rows > 1 && stride % 4))) ||
      local + stride * (rows - 1) + rowWidth * itemSize > viewLength
    )
      fail(path, 'Misaligned accessor or buffer view overrun.');
    return {
      view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      start: offset + local,
      stride,
    };
  };
  const raw = (view: DataView, offset: number, kind: unknown): number => {
    switch (kind) {
      case 5120:
        return view.getInt8(offset);
      case 5121:
        return view.getUint8(offset);
      case 5122:
        return view.getInt16(offset, true);
      case 5123:
        return view.getUint16(offset, true);
      case 5125:
        return view.getUint32(offset, true);
      case 5126:
        return view.getFloat32(offset, true);
      default:
        return fail(root, 'Unsupported component.');
    }
  };
  const values = Array<number>(count * width).fill(0);
  const copyRow = (
    from: ReturnType<typeof readView>,
    sourceRow: number,
    targetRow: number,
  ) => {
    for (let column = 0; column < width; column++) {
      const value = raw(
        from.view,
        from.start + sourceRow * from.stride + column * size,
        component,
      );
      if (!Number.isFinite(value)) fail(root, 'Non-finite animation value.');
      values[targetRow * width + column] = value;
    }
  };
  if (accessor.bufferView !== undefined) {
    const from = readView(
      accessor.bufferView,
      accessor.byteOffset,
      count,
      width,
      size,
      root,
      vertexAttribute,
    );
    for (let row = 0; row < count; row++) copyRow(from, row, row);
  } else if (accessor.byteOffset !== undefined) {
    fail(`${root}/byteOffset`, 'byteOffset requires a bufferView.');
  }
  if (accessor.sparse !== undefined) {
    const sparse = object(accessor.sparse, `${root}/sparse`);
    const sparseCount = integer(sparse.count, `${root}/sparse/count`, count);
    if (!sparseCount)
      fail(`${root}/sparse/count`, 'Sparse count must be positive.');
    const indices = object(sparse.indices, `${root}/sparse/indices`);
    const replacements = object(sparse.values, `${root}/sparse/values`);
    if (![5121, 5123, 5125].includes(indices.componentType as number))
      fail(
        `${root}/sparse/indices/componentType`,
        'Sparse indices must be unsigned integers.',
      );
    const indexSize =
      indices.componentType === 5121
        ? 1
        : indices.componentType === 5123
          ? 2
          : 4;
    const fromIndices = readView(
      indices.bufferView,
      indices.byteOffset,
      sparseCount,
      1,
      indexSize,
      `${root}/sparse/indices`,
      false,
    );
    const fromValues = readView(
      replacements.bufferView,
      replacements.byteOffset,
      sparseCount,
      width,
      size,
      `${root}/sparse/values`,
      false,
    );
    let previous = -1;
    for (let row = 0; row < sparseCount; row++) {
      const target = raw(
        fromIndices.view,
        fromIndices.start + row * indexSize,
        indices.componentType,
      );
      if (target <= previous || target >= count)
        fail(
          `${root}/sparse/indices`,
          'Sparse indices must be strictly increasing and within accessor count.',
        );
      previous = target;
      copyRow(fromValues, row, target);
    }
  }
  for (const field of ['min', 'max'] as const) {
    const bounds = accessor[field];
    if (bounds === undefined && usage !== 'time') continue;
    if (
      !Array.isArray(bounds) ||
      bounds.length !== width ||
      bounds.some(
        (value) => typeof value !== 'number' || !Number.isFinite(value),
      )
    )
      fail(`${root}/${field}`, 'Missing or invalid accessor bounds.');
    for (let column = 0; column < width; column++) {
      let actual = field === 'min' ? Infinity : -Infinity;
      for (let row = 0; row < count; row++)
        actual =
          field === 'min'
            ? Math.min(actual, values[row * width + column])
            : Math.max(actual, values[row * width + column]);
      const declared = (bounds as number[])[column];
      if ((component === 5126 ? Math.fround(declared) : declared) !== actual)
        fail(
          `${root}/${field}`,
          'Bounds disagree with decoded data including sparse replacements.',
        );
    }
  }
  if (normalized) {
    const divisor = signed
      ? size === 1
        ? 127
        : 32767
      : size === 1
        ? 255
        : 65535;
    for (let i = 0; i < values.length; i++)
      values[i] = Math.max(signed ? -1 : 0, values[i] / divisor);
  }
  if (
    usage === 'time' &&
    values.some(
      (value, row) => value < 0 || (row > 0 && value <= values[row - 1]),
    )
  )
    fail(root, 'Animation times must be non-negative and strictly increasing.');
  if (usage === 'weights' && values.some((value) => value < 0 || value > 1))
    fail(root, 'Vertex weights must be in [0, 1].');
  return { values, count, width };
}
